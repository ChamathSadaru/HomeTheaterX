from PIL import Image, ImageDraw, ImageFont
from pathlib import Path
import math

out=Path(__file__).parent
im=Image.new('RGB',(2400,1550),'#f5f7fb')
d=ImageDraw.Draw(im)
def f(n,b=False): return ImageFont.truetype('C:/Windows/Fonts/'+('arialbd.ttf' if b else 'arial.ttf'),n)
def t(x,y,s,n=26,c='#617089',b=False): d.text((x,y),s,font=f(n,b),fill=c)
def center(x,y,w,s,n=26,c='#17243b',b=False):
    length=d.textlength(s,font=f(n,b)); t(x+(w-length)/2,y,s,n,c,b)
def card(x,y,w,h,num,title,sub,accent='#5268ef'):
    d.rounded_rectangle((x+2,y+7,x+w+2,y+h+7),20,fill='#e6ebf4')
    d.rounded_rectangle((x,y,x+w,y+h),20,fill='white',outline='#dce3ee',width=2)
    d.rounded_rectangle((x+24,y+24,x+76,y+76),14,fill=accent)
    center(x+24,y+34,52,num,25,'white',True)
    t(x+96,y+30,title,31,'#17243b',True)
    for i,line in enumerate(sub): t(x+28,y+100+i*36,line,25)
def arrow(points,c='#8c9bb4'):
    d.line(points,fill=c,width=4,joint='curve')
    a,b=points[-2:]; ang=math.atan2(b[1]-a[1],b[0]-a[0]); r=16
    d.polygon([b,(b[0]-r*math.cos(ang-.5),b[1]-r*math.sin(ang-.5)),(b[0]-r*math.cos(ang+.5),b[1]-r*math.sin(ang+.5))],fill=c)

t(100,65,'HomeTheaterX',60,'#17243b',True)
t(100,145,'Architecture flow',33,'#5268ef',True)
t(100,201,'From user action to Windows audio control',27)
d.rounded_rectangle((1910,85,2300,140),20,fill='#e7ecff')
center(1910,99,390,'WINDOWS DESKTOP APP',22,'#5268ef',True)

card(100,320,480,220,'01','User interface',[
    'PyWebview desktop / LAN browser',
    'HTML, CSS + JavaScript',
    'Volume, effects and calibration'])
card(740,320,480,220,'02','Connection layer',[
    'HTTP API: commands + files',
    'WebSocket: controls + live state',
    'Default ports 5000 / 5010'])
card(1380,320,550,220,'03','Python backend',[
    'web_server.py coordinates runtime',
    'HTTP handler + WebSocket manager',
    'Shared AudioBackend instance'])
arrow([(580,422),(740,422)],'#5268ef')
arrow([(1220,422),(1380,422)],'#5268ef')
center(580,373,160,'actions',23)
center(1220,373,160,'dispatch',23)
arrow([(1655,540),(1655,610),(340,610),(340,540)],'#5268ef')
center(650,573,770,'Live feedback: peaks, volume, device and media state',23,'#5268ef')

t(100,678,'SERVICE ROUTING',21,'#617089',True)
arrow([(1655,610),(1655,705),(2100,705),(2100,755)])
d.line([(1655,705),(375,705)],fill='#8c9bb4',width=4)
for x in (375,950,1525): arrow([(x,705),(x,755)])
card(100,755,550,235,'A','Audio control',[
    'AudioBackend + tone_generator',
    'Devices, master / channel volume',
    'Mute, meters and speaker tests'],'#148b80')
card(675,755,550,235,'B','Effects + calibration',[
    'APO presets, upmix, delay / gain',
    'apo_service -> APO config files',
    'Dolby service -> Windows Sound UI'],'#148b80')
card(1250,755,550,235,'C','System integration',[
    'Media metadata + playback control',
    'Bluetooth status / device name',
    'WinRT, registry + Windows tools'],'#148b80')
card(1825,755,475,235,'D','App updates',[
    'GitHub Releases via HTTPS',
    'Download installer',
    'Launch update installation'],'#148b80')

d.rounded_rectangle((100,1045,2300,1180),20,fill='#eaf0f8')
t(130,1070,'SUPPORTING SERVICES',21,'#617089',True)
t(130,1118,'JSON settings',27,'#17243b',True)
t(560,1118,'Tray + notifications',27,'#17243b',True)
t(1130,1118,'Startup + watchdog',27,'#17243b',True)
t(1720,1118,'EXE + installer',27,'#17243b',True)

t(100,1240,'ACTUAL AUDIO FLOW',21,'#148b80',True)
for x,w,title,sub in [(100,550,'Windows playback','Music, video or other applications'),(925,550,'Windows audio engine','Equalizer APO applies enabled effects'),(1750,550,'Output device','Selected speakers / home theater')]:
    d.rounded_rectangle((x,1290,x+w,1405),18,fill='#e4f3f0')
    center(x,1310,w,title,29,'#126e66',True)
    center(x,1360,w,sub,23,'#407d77')
arrow([(650,1348),(925,1348)],'#148b80')
arrow([(1475,1348),(1750,1348)],'#148b80')
t(100,1460,'Source-based overview  /  HTTP and WebSocket carry commands and state; audio stays in the Windows audio pipeline.',23)
im.save(out/'HomeTheaterX-modern-flow.png')
print(out/'HomeTheaterX-modern-flow.png')
