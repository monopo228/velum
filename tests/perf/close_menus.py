# one process: posts Escape to the menu as soon as it is seen, prints a line per menu
import ctypes as c, sys, time
from ctypes import wintypes as w
u=c.WinDLL('user32'); pid=int(sys.argv[1])
def wins():
    r=[]
    @c.WINFUNCTYPE(c.c_bool,w.HWND,w.LPARAM)
    def f(h,_):
        p=w.DWORD(); u.GetWindowThreadProcessId(h,c.byref(p))
        if p.value==pid and u.IsWindowVisible(h):
            q=w.RECT();u.GetWindowRect(h,c.byref(q)); r.append((h,q.right-q.left,q.bottom-q.top))
        return True
    u.EnumWindows(f,0); return r
print('ready',flush=True)
while True:
    a=wins(); main=[h for h,x,y in a if x>=700]
    if main and any(100<x<700 and y>100 for h,x,y in a):
        time.sleep(.04)
        for m in main: u.PostMessageW(m,0x100,0x1B,0); u.PostMessageW(m,0x101,0x1B,0)
        t=time.time()
        while any(100<x<700 and y>100 for h,x,y in wins()) and time.time()-t<1: time.sleep(.005)
        print('closed',flush=True)
    time.sleep(.004)
