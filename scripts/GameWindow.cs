using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

// Window metadata only. No injection, hooks, or game memory access.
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
            Console.WriteLine("{0} {1} {2} {3} {4}", p.X, p.Y, r.Width, r.Height,
                !IsIconic(w) && w == GetForegroundWindow() ? 1 : 0);
            return;
        }
    }
}
