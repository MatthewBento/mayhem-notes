"use strict";

const tls = require("tls");
const crypto = require("crypto");
const { lcuAuthHeader } = require("../shared/lockfile");

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const LCU_WS_TOPICS = [
  "OnJsonApiEvent_lol-champ-select_v1_session",
  "OnJsonApiEvent_lol-gameflow_v1_gameflow-phase",
  "OnJsonApiEvent_lol-gameflow_v1_session",
  "OnJsonApiEvent_lol-lobby-team-builder_champ-select_v1_subset-champion-list",
  "OnJsonApiEvent_lol-lobby_v2_lobby",
];

function computeAcceptKey(key) {
  return crypto.createHash("sha1").update(String(key) + WS_GUID).digest("base64");
}

function encodeWsFrame(payload, opcode = 0x1) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(String(payload || ""), "utf8");
  const len = body.length;
  let headerLen = 2;
  if (len >= 126 && len < 65536) headerLen = 4;
  else if (len >= 65536) headerLen = 10;

  const mask = crypto.randomBytes(4);
  const frame = Buffer.allocUnsafe(headerLen + 4 + len);
  frame[0] = 0x80 | (opcode & 0x0f);

  let offset = 2;
  if (len < 126) {
    frame[1] = 0x80 | len;
  } else if (len < 65536) {
    frame[1] = 0x80 | 126;
    frame.writeUInt16BE(len, 2);
    offset = 4;
  } else {
    frame[1] = 0x80 | 127;
    frame.writeBigUInt64BE(BigInt(len), 2);
    offset = 10;
  }

  mask.copy(frame, offset);
  offset += 4;
  for (let i = 0; i < len; i++) {
    frame[offset + i] = body[i] ^ mask[i & 3];
  }
  return frame;
}

function parseWsFrames(buffer) {
  const frames = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const first = buffer[offset];
    const second = buffer[offset + 1];
    const fin = Boolean(first & 0x80);
    const opcode = first & 0x0f;
    const masked = Boolean(second & 0x80);
    let len = second & 0x7f;
    let pos = offset + 2;

    if (len === 126) {
      if (pos + 2 > buffer.length) break;
      len = buffer.readUInt16BE(pos);
      pos += 2;
    } else if (len === 127) {
      if (pos + 8 > buffer.length) break;
      len = Number(buffer.readBigUInt64BE(pos));
      pos += 8;
    }

    const maskLen = masked ? 4 : 0;
    if (pos + maskLen + len > buffer.length) break;

    let payload = buffer.subarray(pos + maskLen, pos + maskLen + len);
    if (masked) {
      const mask = buffer.subarray(pos, pos + 4);
      const unmasked = Buffer.allocUnsafe(len);
      for (let i = 0; i < len; i++) unmasked[i] = payload[i] ^ mask[i & 3];
      payload = unmasked;
    } else {
      payload = Buffer.from(payload);
    }

    frames.push({ fin, opcode, payload });
    offset = pos + maskLen + len;
  }
  return { frames, remaining: buffer.subarray(offset) };
}

function parseLcuWsMessage(text) {
  if (!text) return null;
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    return null;
  }
  if (!Array.isArray(parsed) || parsed[0] !== 8 || !parsed[2] || typeof parsed[2] !== "object") {
    return null;
  }
  const topic = String(parsed[1] || "");
  const payload = parsed[2];
  return {
    topic,
    uri: String(payload.uri || ""),
    eventType: String(payload.eventType || ""),
    data: payload.data,
  };
}

function createLcuWsClient(options = {}) {
  const onEvent = typeof options.onEvent === "function" ? options.onEvent : () => {};
  const onStatus = typeof options.onStatus === "function" ? options.onStatus : () => {};
  const topics = Array.isArray(options.topics) && options.topics.length ? options.topics : LCU_WS_TOPICS;
  const connectTls = options.connectTls || ((opts) => tls.connect(opts));

  let auth = null;
  let authKey = "";
  let socket = null;
  let connected = false;
  let closed = false;
  let reconnectTimer = null;
  let reconnectDelay = 500;

  function clearReconnect() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
  }

  function setConnected(next) {
    if (connected === next) return;
    connected = next;
    try {
      onStatus(connected);
    } catch {
      /* ignore listener errors */
    }
  }

  function teardownSocket() {
    if (!socket) return;
    const old = socket;
    socket = null;
    old.removeAllListeners();
    try {
      old.destroy();
    } catch {
      /* already closed */
    }
    setConnected(false);
  }

  function scheduleReconnect() {
    clearReconnect();
    if (closed || !auth || !auth.port || !auth.password) return;
    const delay = reconnectDelay;
    reconnectDelay = Math.min(reconnectDelay * 2, 5000);
    reconnectTimer = setTimeout(() => {
      reconnectTimer = null;
      if (!closed && auth) connect();
    }, delay);
  }

  function connect() {
    clearReconnect();
    teardownSocket();
    if (closed || !auth || !auth.port || !auth.password) return;

    const currentAuth = auth;
    const wsKey = crypto.randomBytes(16).toString("base64");
    const expectedAccept = computeAcceptKey(wsKey);
    let handshakeDone = false;
    let rawBuffer = Buffer.alloc(0);
    let fragments = [];

    const sock = connectTls({
      host: "127.0.0.1",
      port: Number(currentAuth.port),
      rejectUnauthorized: false,
    });
    socket = sock;

    const handleDisconnect = () => {
      if (socket !== sock) return;
      teardownSocket();
      scheduleReconnect();
    };

    sock.on("secureConnect", () => {
      if (socket !== sock) return;
      const req = [
        "GET / HTTP/1.1",
        `Host: 127.0.0.1:${currentAuth.port}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        `Authorization: ${lcuAuthHeader(currentAuth.password)}`,
        `Sec-WebSocket-Key: ${wsKey}`,
        "Sec-WebSocket-Version: 13",
        "",
        "",
      ].join("\r\n");
      sock.write(req);
    });

    sock.on("data", (chunk) => {
      if (socket !== sock) return;
      rawBuffer = Buffer.concat([rawBuffer, chunk]);

      if (!handshakeDone) {
        const headerEnd = rawBuffer.indexOf("\r\n\r\n");
        if (headerEnd === -1) return;
        const headerText = rawBuffer.subarray(0, headerEnd).toString("utf8");
        rawBuffer = rawBuffer.subarray(headerEnd + 4);
        const lines = headerText.split("\r\n");
        const statusLine = lines[0] || "";
        const acceptHeader = lines
          .find((l) => l.toLowerCase().startsWith("sec-websocket-accept:"))
          ?.split(":")
          .slice(1)
          .join(":")
          .trim();

        if (!statusLine.includes(" 101 ") || (acceptHeader && acceptHeader !== expectedAccept)) {
          handleDisconnect();
          return;
        }
        handshakeDone = true;
        reconnectDelay = 500;
        setConnected(true);
        for (const topic of topics) {
          sock.write(encodeWsFrame(JSON.stringify([5, topic])));
        }
      }

      if (!rawBuffer.length) return;
      const { frames, remaining } = parseWsFrames(rawBuffer);
      rawBuffer = Buffer.from(remaining);

      for (const frame of frames) {
        if (frame.opcode === 0x8) {
          handleDisconnect();
          return;
        }
        if (frame.opcode === 0x9) {
          // Ping -> Pong
          try {
            sock.write(encodeWsFrame(frame.payload, 0xa));
          } catch {
            /* ignore */
          }
          continue;
        }
        if (frame.opcode === 0xa) continue; // Pong

        if (frame.opcode === 0x1 || frame.opcode === 0x0) {
          if (frame.opcode === 0x1) fragments = [frame.payload];
          else fragments.push(frame.payload);

          if (frame.fin) {
            const text = Buffer.concat(fragments).toString("utf8");
            fragments = [];
            const event = parseLcuWsMessage(text);
            if (event) {
              try {
                onEvent(event);
              } catch {
                /* keep stream alive */
              }
            }
          }
        }
      }
    });

    sock.on("error", handleDisconnect);
    sock.on("close", handleDisconnect);
    sock.on("end", handleDisconnect);
  }

  function syncAuth(nextAuth) {
    if (closed) return;
    const nextKey = nextAuth && nextAuth.port && nextAuth.password
      ? `${nextAuth.port}:${nextAuth.password}`
      : "";
    if (!nextKey) {
      auth = null;
      authKey = "";
      clearReconnect();
      teardownSocket();
      return;
    }
    if (nextKey === authKey && (connected || socket)) return;
    auth = nextAuth;
    authKey = nextKey;
    reconnectDelay = 500;
    connect();
  }

  function close() {
    closed = true;
    auth = null;
    authKey = "";
    clearReconnect();
    teardownSocket();
  }

  return {
    syncAuth,
    isConnected: () => connected,
    close,
  };
}

module.exports = {
  LCU_WS_TOPICS,
  computeAcceptKey,
  encodeWsFrame,
  parseWsFrames,
  parseLcuWsMessage,
  createLcuWsClient,
};
