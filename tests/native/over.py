# over.py <window> <colour> <count>: puts a plain window of our own behind a window of the test and prints how bright its tabs are
import ctypes as c, json, sys, time
from ctypes import wintypes as w
u,g=c.WinDLL('user32'),c.WinDLL('gdi32');u.SetProcessDpiAwarenessContext(c.c_void_p(-4))
u.CreateWindowExW.argtypes=[w.DWORD,w.LPCWSTR,w.LPCWSTR,w.DWORD]+[c.c_int]*4+[w.HWND,w.HMENU,w.HINSTANCE,w.LPVOID];u.CreateWindowExW.restype=w.HWND
u.GetDC.argtypes=[w.HWND];u.GetDC.restype=w.HDC;u.FillRect.argtypes=[w.HDC,c.POINTER(w.RECT),w.HBRUSH];g.CreateSolidBrush.restype=w.HBRUSH;g.GetPixel.argtypes=[w.HDC,c.c_int,c.c_int];g.GetPixel.restype=w.DWORD
main,color,count=int(sys.argv[1]),int(sys.argv[2],16),int(sys.argv[3])
r=w.RECT();u.GetWindowRect(w.HWND(main),c.byref(r));W,H=r.right-r.left+80,r.bottom-r.top+80
back=u.CreateWindowExW(0x8000080,'Static','',0x90000000,r.left-40,r.top-40,W,H,None,None,None,None)
top=lambda h,z:u.SetWindowPos(w.HWND(h),w.HWND(z),0,0,0,0,0x13)
top(back,-1);top(main,-1);brush=g.CreateSolidBrush(color);end=time.time()+1.5;m=w.MSG()
while time.time()<end:
    while u.PeekMessageW(c.byref(m),None,0,0,1):u.DispatchMessageW(c.byref(m))
    u.FillRect(u.GetDC(back),c.byref(w.RECT(0,0,W,H)),brush);time.sleep(.1)
screen=u.GetDC(None)
def bright(x):
    p=g.GetPixel(screen,r.left+x,r.top+10);return round((p&255)*.3+(p>>8&255)*.59+(p>>16&255)*.11)
# Each of six tabs is 161 wide, the first begins at 50.
print(json.dumps([bright(50+161*i+80) for i in range(count)]));top(main,-2)
