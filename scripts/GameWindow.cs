using System;
using System.Diagnostics;
using System.Drawing;
using System.Runtime.InteropServices;

// Window metadata and a narrow visible card border sample. No injection, hooks, or game memory access.
class GameWindow {
    [StructLayout(LayoutKind.Sequential)] struct Rect { public int X, Y, Width, Height; }
    [StructLayout(LayoutKind.Sequential)] struct Point { public int X, Y; }
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr w, out Rect r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr w, ref Point p);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr w);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetProcessDpiAwarenessContext(IntPtr context);
    [DllImport("user32.dll")] static extern int GetWindowLong(IntPtr hWnd, int nIndex);
    [DllImport("user32.dll")] static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

    const int GWL_EXSTYLE = -20;
    const int WS_EX_TRANSPARENT = 0x00000020;
    const int WS_EX_TOOLWINDOW = 0x00000080;
    const int WS_EX_LAYERED = 0x00080000;
    const int WS_EX_NOACTIVATE = 0x08000000;

    static void ApplyClickThrough(IntPtr hwnd) {
        int ex = GetWindowLong(hwnd, GWL_EXSTYLE);
        SetWindowLong(hwnd, GWL_EXSTYLE, ex | WS_EX_TRANSPARENT | WS_EX_TOOLWINDOW | WS_EX_LAYERED | WS_EX_NOACTIVATE);
    }

    // Compare just the light title lettering. Never forward pixels or pointer events.
    static int[] TitleHashes(Bitmap titles, int[] left, int width) {
        var rect = new Rectangle(0, 0, titles.Width, titles.Height);
        var data = titles.LockBits(rect, System.Drawing.Imaging.ImageLockMode.ReadOnly,
            System.Drawing.Imaging.PixelFormat.Format32bppArgb);
        try {
            int[] hashes = new int[left.Length];
            for (int slot = 0; slot < left.Length; slot++) {
                int hash = 17;
                for (int y = 0; y < titles.Height; y++) {
                    for (int i = left[slot]; i < left[slot] + width; i++) {
                        int rgb = Marshal.ReadInt32(data.Scan0, y*data.Stride + i*4);
                        if ((rgb & 255) > 125 && ((rgb >> 8) & 255) > 155 && ((rgb >> 16) & 255) > 155)
                            hash = unchecked(hash * 31 + y * titles.Width + i);
                    }
                }
                hashes[slot] = hash;
            }
            return hashes;
        } finally { titles.UnlockBits(data); }
    }

    static void Watch(IntPtr w, string[] args) {
        Rect r;
        var p = new Point();
        if (!GetClientRect(w, out r) || !ClientToScreen(w, ref p)) return;
        int center = Int32.Parse(args[1]) * r.Width / 10000;
        int pitch = Int32.Parse(args[2]) * r.Width / 10000;
        int top = Int32.Parse(args[3]) * r.Height / 10000;
        // watch, center, pitch, top, one x per card, width, y, height
        int count = args.Length - 7;
        double margin = pitch * (count / 2.0 - 0.1);
        if (pitch < 20 || center < margin || center + margin >= r.Width) return;
        // Use the same row and columns as the successful OCR pass, including compact cards.
        int[] left = new int[count];
        int width = (int)Math.Round(Int32.Parse(args[4+count]) * r.Width / 10000.0);
        int titleY = (int)Math.Round(Int32.Parse(args[5+count]) * r.Height / 10000.0);
        int height = (int)Math.Round(Int32.Parse(args[6+count]) * r.Height / 10000.0);
        if (width <= 0 || height <= 0 || titleY < 0 || titleY > r.Height - height) return;
        for (int i = 0; i < count; i++) {
            left[i] = (int)Math.Round(Int32.Parse(args[4+i]) * r.Width / 10000.0);
            if (left[i] < 0 || left[i] > r.Width - width) return;
        }
        int misses = 0;
        int[] previous = null;
        using (var titles = new Bitmap(r.Width, height))
        using (var titleDC = Graphics.FromImage(titles))
        using (var strip = new Bitmap(r.Width, Math.Max(6, r.Height / 60)))
        using (var g = Graphics.FromImage(strip)) {
            for (int tick = 0; tick < 1500 && GetForegroundWindow() == w; tick++) {
                g.CopyFromScreen(p.X, p.Y + top - 2, 0, 0, strip.Size);
                int visible = 0;
                for (int card = 0; card < count; card++) {
                    for (int y = 0; y < strip.Height; y++) {
                        int bright = 0;
                        for (int k = -4; k <= 4; k++) {
                            var c = strip.GetPixel(center + pitch*(2*card-count+1)/2 + pitch*k/16, y);
                            if (c.R+c.G+c.B > 490 && Math.Max(c.R, Math.Max(c.G,c.B)) > 208) bright++;
                        }
                        if (bright >= 6) { visible++; break; }
                    }
                }
                misses = visible >= 2 ? 0 : misses + 1;
                if (misses >= 2) {
                    if (tick > 1) Console.WriteLine("gone");
                    return;
                }
                if (visible >= 2 && tick % 2 == 0) {
                    titleDC.CopyFromScreen(p.X, p.Y + titleY, 0, 0, titles.Size);
                    var hashes = TitleHashes(titles, left, width);
                    int mask = 0;
                    for (int i = 0; i < count; i++)
                        if (previous != null && hashes[i] != previous[i]) mask |= 1 << i;
                    if (mask != 0) Console.WriteLine("changed " + mask);
                    previous = hashes;
                }
                System.Threading.Thread.Sleep(45);
            }
        }
    }

    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr window, out uint processId);
    static void Main(string[] args) {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        if (args != null && args.Length >= 2 && args[0] == "clickthrough") {
            long raw;
            if (long.TryParse(args[1], out raw) && raw != 0) ApplyClickThrough(new IntPtr(raw));
            return;
        }
        if (args.Length == 1 && args[0] == "scout") {
            var active = GetForegroundWindow();
            uint pid;
            GetWindowThreadProcessId(active, out pid);
            using (var proc = Process.GetProcessById((int)pid)) {
                if (proc.ProcessName != "LeagueClientUx" && proc.ProcessName != "League of Legends") return;
            }
            Rect bounds;
            var origin = new Point();
            if (GetClientRect(active, out bounds) && ClientToScreen(active,ref origin))
                Console.WriteLine("{0} {1} {2} {3}",origin.X,origin.Y,bounds.Width,bounds.Height);
            return;
        }
        if (args.Length == 1 && args[0] == "focuswatch") {
            for (;;) {
                foreach (var game in Process.GetProcessesByName("League of Legends")) {
                    var w = game.MainWindowHandle;
                    var p = new Point();
                    Rect r;
                    if (w == IntPtr.Zero || !GetClientRect(w, out r) || !ClientToScreen(w, ref p)) continue;
                    Console.WriteLine("{0} {1} {2} {3} {4}", p.X, p.Y, r.Width, r.Height,
                        !IsIconic(w) && w == GetForegroundWindow() ? 1 : 0);
                    break;
                }
                System.Threading.Thread.Sleep(200);
            }
        }
        foreach (var game in Process.GetProcessesByName("League of Legends")) {
            var w = game.MainWindowHandle;
            var p = new Point();
            Rect r;
            if (w == IntPtr.Zero || !GetClientRect(w, out r) || !ClientToScreen(w, ref p)) continue;
            if (args.Length >= 9 && args.Length <= 11 && args[0] == "watch") {
                try { Watch(w, args); } catch { /* Regular OCR remains active. */ }
                return;
            }
            Console.WriteLine("{0} {1} {2} {3} {4}", p.X, p.Y, r.Width, r.Height,
                !IsIconic(w) && w == GetForegroundWindow() ? 1 : 0);
            return;
        }
    }
}
