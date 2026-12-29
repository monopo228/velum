# Test helper: finds windows of ONE process we started, captures and posts input to them only.
import ctypes as c, sys, struct, zlib, time
from ctypes import wintypes as w
u=c.WinDLL('user32',use_last_error=True); g=c.WinDLL('gdi32')
u.SetProcessDpiAwarenessContext(c.c_void_p(-4))
u.GetDC.restype=c.c_void_p; g.CreateCompatibleDC.restype=c.c_void_p; g.CreateCompatibleBitmap.restype=c.c_void_p
def wins(pid):
    r=[]
    @c.WINFUNCTYPE(c.c_bool,w.HWND,w.LPARAM)
    def f(h,_):
        p=w.DWORD(); u.GetWindowThreadProcessId(h,c.byref(p))
        if p.value==pid and u.IsWindowVisible(h):
            cl=c.create_unicode_buffer(99);u.GetClassNameW(h,cl,99)
            t=c.create_unicode_buffer(300);u.GetWindowTextW(h,t,300)
            q=w.RECT();u.GetWindowRect(h,c.byref(q))
            r.append((h,cl.value,t.value,(q.left,q.top,q.right-q.left,q.bottom-q.top)))
        return True
    u.EnumWindows(f,0); return r
def shot(h,path):
    q=w.RECT();u.GetWindowRect(h,c.byref(q));W,H=q.right-q.left,q.bottom-q.top
    d=u.GetDC(None);m=g.CreateCompatibleDC(c.c_void_p(d));b=g.CreateCompatibleBitmap(c.c_void_p(d),W,H)
    g.SelectObject(c.c_void_p(m),c.c_void_p(b));u.PrintWindow(w.HWND(h),c.c_void_p(m),2)
    hd=c.create_string_buffer(struct.pack('<IiiHHIIiiII',40,W,-H,1,32,0,0,0,0,0,0),64);buf=c.create_string_buffer(W*H*4)
    g.GetDIBits(c.c_void_p(m),c.c_void_p(b),0,H,buf,hd,0)
    a=bytearray(buf.raw);o=bytearray(W*H*3);o[0::3]=a[2::4];o[1::3]=a[1::4];o[2::3]=a[0::4]
    raw=b''.join(b'\0'+bytes(o[y*W*3:(y+1)*W*3]) for y in range(H))
    k=lambda t,x:struct.pack('>I',len(x))+t+x+struct.pack('>I',zlib.crc32(t+x))
    open(path,'wb').write(b'\x89PNG\r\n\x1a\n'+k(b'IHDR',struct.pack('>IIBBBBB',W,H,8,2,0,0,0))+k(b'IDAT',zlib.compress(raw,3))+k(b'IEND',b''))
def click(h,x,y,btn='l'):
    # x,y relative to the window; converted to client coordinates
    q=w.RECT();u.GetWindowRect(h,c.byref(q));p=w.POINT(q.left+x,q.top+y);u.ScreenToClient(w.HWND(h),c.byref(p))
    l=(p.y&0xffff)<<16|(p.x&0xffff);D,U,K=(0x201,0x202,1) if btn=='l' else (0x204,0x205,2)
    u.PostMessageW(w.HWND(h),0x200,0,l);time.sleep(.05);u.PostMessageW(w.HWND(h),D,K,l);time.sleep(.05);u.PostMessageW(w.HWND(h),U,0,l)
if __name__=='__main__':
    pid=int(sys.argv[1]);cmd=sys.argv[2]
    if cmd=='list':
        for x in wins(pid):print(x)
    elif cmd=='shot':shot(int(sys.argv[3]),sys.argv[4])
    elif cmd=='click':click(int(sys.argv[3]),int(sys.argv[4]),int(sys.argv[5]),*sys.argv[6:7])
    elif cmd=='move':
        h,x,y=map(int,sys.argv[3:6]);u.PostMessageW(w.HWND(h),0x200,0,(y&0xffff)<<16|(x&0xffff))
    elif cmd=='key':
        for k in sys.argv[4:]:
            v=int(k,0);u.PostMessageW(w.HWND(int(sys.argv[3])),0x100,v,1);time.sleep(.05);u.PostMessageW(w.HWND(int(sys.argv[3])),0x101,v,0xC0000001);time.sleep(.1)
    elif cmd=='dbl':
        h,x,y=map(int,sys.argv[3:6]);l=(y&0xffff)<<16|(x&0xffff)
        for m,k in((0x200,0),(0x201,1),(0x202,0),(0x203,1),(0x202,0)):u.PostMessageW(w.HWND(h),m,k,l);time.sleep(.04)
