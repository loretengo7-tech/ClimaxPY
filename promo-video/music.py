import numpy as np, wave
SR=44100; D=74.5; N=int(SR*D); L=np.zeros(N); R=np.zeros(N)
rng=np.random.default_rng(7)
def f(n): return 440*2**((n-69)/12)
def add(sig,t0,pan=0.5,g=1.0):
    i=int(t0*SR); j=min(N,i+len(sig)); s=sig[:j-i]*g
    L[i:j]+=s*np.sqrt(1-pan); R[i:j]+=s*np.sqrt(pan)
def pad(notes,t0,dur,g=.05):
    t=np.arange(int(dur*SR))/SR; env=np.minimum(1,t/1.2)*np.minimum(1,(dur-t)/1.5).clip(0)
    s=sum(np.sin(2*np.pi*f(n)*t*(1+d))+.3*np.sin(4*np.pi*f(n)*t) for n in notes for d in(-.002,.002))
    add(s*env*g/len(notes),t0,.5)
def pluck(n,t0,g=.12,pan=.5):
    t=np.arange(int(2.5*SR))/SR; e=np.exp(-t*2.6)*np.minimum(1,t/.005)
    s=(np.sin(2*np.pi*f(n)*t)+.35*np.sin(4*np.pi*f(n)*t)*np.exp(-t*4)+.12*np.sin(6*np.pi*f(n)*t)*np.exp(-t*6))*e
    add(s*g,t0,pan)
def bass(n,t0,dur,g=.09):
    t=np.arange(int(dur*SR))/SR; e=np.minimum(1,t/.05)*np.exp(-t*.8)
    add(np.sin(2*np.pi*f(n)*t)*e*g,t0,.5)
# Parte 1 (0-15.5): tensa, La menor con drone y lluvia suave
noise=rng.standard_normal(int(16*SR)); 
from numpy.fft import rfft,irfft
sp=rfft(noise); fr=np.fft.rfftfreq(len(noise),1/SR); sp*=np.exp(-((fr-3000)/2500)**2); rn=irfft(sp,len(noise))
rn/=np.abs(rn).max(); env=np.minimum(1,np.arange(len(rn))/SR/2)*np.clip((16-np.arange(len(rn))/SR)/2,0,1)
add(rn*env*.05,0,.5)
pad([45,52,57],0,8.2,.07); pad([41,48,57],7.8,8.2,.07)
for k,n in enumerate([69,72,76,72, 69,72,77,72, 69,72,76,74, 72,69,65,64]): pluck(n,0.6+k*.92,.06,.3+.4*(k%2))
# Parte 2 (15.5-74): luminosa, 84 bpm, C G Am F
bpm=84; beat=60/bpm; bar=4*beat
prog=[([48,55,60,64],[64,67,72,76]),([43,55,59,62],[62,67,71,74]),([45,52,57,60],[60,64,69,72]),([41,53,57,60],[60,65,69,72])]
t=15.5; i=0
while t<70.5:
    lo,ar=prog[i%4]; pad(lo[1:],t,bar+.6,.055); bass(lo[0]-12+12,t,bar,.08)
    pat=[0,2,1,3,2,1,3,2]
    for k in range(8): pluck(ar[pat[k]],t+k*beat/2,.075 if k%2==0 else .05,.35+.3*(k%3)/2)
    t+=bar; i+=1
# acorde final
pad([48,55,60,64,67],t,4.0,.08); bass(36,t,4,.1)
for k,n in enumerate([72,76,79,84]): pluck(n,t+k*.18,.08,.3+.13*k)
# reverb simple
ir_t=np.arange(int(2.2*SR))/SR; ir=rng.standard_normal(len(ir_t))*np.exp(-ir_t*2.8); ir[0]=0
def conv(x): 
    n=len(x)+len(ir); F=np.fft.rfft; return np.fft.irfft(F(x,n)*F(ir,n),n)[:len(x)]
L2=L+conv(L)*.06; R2=R+conv(R)*.06
fade=np.clip((D-np.arange(N)/SR)/2.5,0,1); L2*=fade; R2*=fade
m=max(np.abs(L2).max(),np.abs(R2).max()); st=(np.stack([L2,R2],1)/m*.8*32767).astype(np.int16)
w=wave.open('music.wav','wb'); w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes(st.tobytes()); w.close()
