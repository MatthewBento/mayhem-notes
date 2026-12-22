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

    // The OCR frame supplies normalized coordinates. Only sample the top rims.
    static void Watch(IntPtr w, string[] args) {
        Rect r;
        var p = new Point();
        if (!GetClientRect(w, out r) || !ClientToScreen(w, ref p)) return;
        int center = Int32.Parse(args[1]) * r.Width / 10000;
        int pitch = Int32.Parse(args[2]) * r.Width / 10000;
        int top = Int32.Parse(args[3]) * r.Height / 10000;
        if (pitch < 20 || center < pitch*1.4 || center + pitch*1.4 >= r.Width) return;
        int misses = 0;
        using (var strip = new Bitmap(r.Width, Math.Max(6, r.Height / 60)))
        using (var g = Graphics.FromImage(strip)) {
            for (int tick = 0; tick < 1500 && GetForegroundWindow() == w; tick++) {
                g.CopyFromScreen(p.X, p.Y + top - 2, 0, 0, strip.Size);
                int visible = 0;
                for (int card = -1; card <= 1; card++) {
                    for (int y = 0; y < strip.Height; y += 2) {
                        int bright = 0;
                        for (int k = -4; k <= 4; k++) {
                            var c = strip.GetPixel(center + pitch*card + pitch*k/16, y);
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
                System.Threading.Thread.Sleep(45);
            }
        }
    }

    static void Main(string[] args) {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
        if (args != null && args.Length >= 2 && args[0] == "clickthrough") {
            long raw;
            if (long.TryParse(args[1], out raw) && raw != 0) ApplyClickThrough(new IntPtr(raw));
            return;
        }
        foreach (var game in Process.GetProcessesByName("League of Legends")) {
            var w = game.MainWindowHandle;
            var p = new Point();
            Rect r;
            if (w == IntPtr.Zero || !GetClientRect(w, out r) || !ClientToScreen(w, ref p)) continue;
            if (args.Length == 4 && args[0] == "watch") {
                try { Watch(w, args); } catch { /* Regular OCR remains active. */ }
                return;
            }
            Console.WriteLine("{0} {1} {2} {3} {4}", p.X, p.Y, r.Width, r.Height,
                !IsIconic(w) && w == GetForegroundWindow() ? 1 : 0);
            return;
        }
    }
}
