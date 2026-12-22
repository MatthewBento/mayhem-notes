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
    static void Main() {
        SetProcessDpiAwarenessContext(new IntPtr(-4));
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
