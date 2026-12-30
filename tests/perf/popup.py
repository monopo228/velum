# prints the time when a popup window of the process appears; one line per appearance
import ctypes as c, sys, time
from ctypes import wintypes as w
u=c.WinDLL('user32'); pid=int(sys.argv[1]); seen=False
def popup():
    r=[]
    @c.WINFUNCTYPE(c.c_bool,w.HWND,w.LPARAM)
    def f(h,_):
        p=w.DWORD(); u.GetWindowThreadProcessId(h,c.byref(p))
        if p.value==pid and u.IsWindowVisible(h):
            q=w.RECT();u.GetWindowRect(h,c.byref(q))
            if 100<q.right-q.left<700 and q.bottom-q.top>100: r.append(h)
        return True
    u.EnumWindows(f,0); return r
print('ready',flush=True)
while True:
    n=bool(popup())
    if n and not seen: print(time.time()*1000,flush=True)
    seen=n; time.sleep(.002)
