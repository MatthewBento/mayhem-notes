"use strict";
if (process.platform === "win32") {
  const path = require("path");
  const compiler = path.join(process.env.SystemRoot, "Microsoft.NET", "Framework64", "v4.0.30319", "csc.exe");
  require("child_process").execFileSync(compiler, ["/nologo", "/reference:System.Drawing.dll", "/out:" + path.resolve("build/GameWindow.exe"), path.resolve("scripts/GameWindow.cs")], { stdio: "inherit" });
}
