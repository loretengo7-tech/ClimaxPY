const { chromium } = require('playwright');const {spawn}=require('child_process');
(async()=>{
const ff=spawn('ffmpeg',['-y','-f','image2pipe','-framerate','60','-c:v','mjpeg','-i','-','-vf','tmix=frames=2:weights=1 1,fps=30','-c:v','libx264','-crf','12','-preset','medium','-pix_fmt','yuv420p','raw.mp4'],{stdio:['pipe','ignore','inherit']});
const b=await chromium.launch({args:['--use-gl=angle','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const p=await b.newPage({viewport:{width:1080,height:1920}});p.on('pageerror',e=>console.log('ERR',e.message));
await p.goto('http://localhost:8765/film.html');await p.waitForFunction('window.READY',null,{timeout:120000});
const FPS=60,N=FPS*74;
for(let i=0;i<N;i++){await p.evaluate(t=>renderAt(t),i/FPS);const buf=await p.screenshot({type:'jpeg',quality:95});
 if(!ff.stdin.write(buf))await new Promise(r=>ff.stdin.once('drain',r));if(i%600===0)console.log('frame',i,new Date().toISOString())}
ff.stdin.end();await new Promise(r=>ff.on('close',r));await b.close();console.log('DONE')})();
