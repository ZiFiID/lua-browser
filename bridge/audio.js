'use strict';
// Tab audio -> small standalone ogg chunks. Only records while sound is audible.
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const PAGE_JS = `(()=>{
if(window.__lbA||!window.lbAudio)return;window.__lbA=1;
const send=window.lbAudio,fid=Math.random().toString(36).slice(2,6);
const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return;
let M,D,an,buf,rec,last=0,started=0;
const wired=new WeakSet();
function init(){if(M)return;M=new AC();D=M.createMediaStreamDestination();an=M.createAnalyser();an.fftSize=512;buf=new Float32Array(512);
const g=M.createGain();g.connect(D);g.connect(an);M.__in=g;setInterval(poll,200);}
function wake(){try{if(M&&M.state!=='running')M.resume();}catch(e){}}
function feed(stream){try{init();wake();M.createMediaStreamSource(stream).connect(M.__in);}catch(e){}}
function hookEl(el){if(wired.has(el))return;wired.add(el);
const go=()=>{try{const s=(el.captureStream||el.mozCaptureStream).call(el);if(s.getAudioTracks().length){feed(new MediaStream(s.getAudioTracks()));el.removeEventListener('playing',go);}}catch(e){}};
el.addEventListener('playing',go);if(!el.paused)go();}
const oc=AudioNode.prototype.connect;
AudioNode.prototype.connect=function(t){const r=oc.apply(this,arguments);
try{if(typeof AudioDestinationNode!=='undefined'&&t instanceof AudioDestinationNode&&this.context!==M){const c=this.context;if(!c.__tap){c.__tap=c.createMediaStreamDestination();feed(c.__tap.stream);}oc.call(this,c.__tap);}}catch(e){}return r;};
function scan(){document.querySelectorAll('audio,video').forEach(hookEl);}
new MutationObserver(scan).observe(document,{childList:true,subtree:true});document.addEventListener('DOMContentLoaded',scan);
addEventListener('pointerdown',wake,true);addEventListener('keydown',wake,true);
function poll(){if(!an)return;an.getFloatTimeDomainData(buf);let m=0;for(let i=0;i<buf.length;i++){const v=Math.abs(buf[i]);if(v>m)m=v;}
if(m>0.002)last=Date.now();if(Date.now()-last<2500&&!rec)cycle();}
function cycle(){if(rec)return;let r;try{r=new MediaRecorder(D.stream,{mimeType:'audio/webm;codecs=opus',audioBitsPerSecond:32000});}catch(e){return;}
rec=r;started=Date.now();const parts=[];
r.ondataavailable=e=>{if(e.data&&e.data.size)parts.push(e.data);};
r.onstop=()=>{rec=null;const heard=last>=started-100;const b=new Blob(parts,{type:'audio/webm'});
if(heard&&b.size>200){const fr=new FileReader();fr.onload=()=>{try{send(fid,String(fr.result).split(',')[1]);}catch(e){}};fr.readAsDataURL(b);}
if(Date.now()-last<2500)cycle();};
r.start();setTimeout(()=>{try{r.state!=='inactive'&&r.stop();}catch(e){}},1000);}
})();`;

function findFfmpeg(dir, cfgPath) {
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const c = [cfgPath, path.join(dir, exe)].filter(Boolean);
  for (const p of c) if (fs.existsSync(p)) return p;
  return exe; // PATH
}

function encode(ff, webm) {
  return new Promise((resolve) => {
    const p = spawn(ff, ['-loglevel', 'error', '-i', 'pipe:0', '-vn', '-ac', '1', '-ar', '32000', '-c:a', 'libvorbis', '-q:a', '1', '-f', 'ogg', 'pipe:1'], { stdio: ['pipe', 'pipe', 'ignore'], windowsHide: true });
    const out = [];
    let done = false;
    const fin = (v) => {
      if (!done) {
        done = true;
        clearTimeout(t);
        resolve(v);
      }
    };
    const t = setTimeout(() => {
      try {
        p.kill();
      } catch (e) {}
      fin(null);
    }, 6000);
    p.on('error', () => fin(null));
    p.stdout.on('data', (d) => out.push(d));
    p.on('close', () => fin(out.length ? Buffer.concat(out) : null));
    p.stdin.on('error', () => {});
    p.stdin.end(webm);
  });
}

// attach(page, onChunk(oggBase64, frameTag), opts) -> Promise
async function attach(page, onChunk, opts) {
  if (opts.disabled) return;
  let busy = 0;
  await page.exposeFunction('lbAudio', async (fid, b64) => {
    if (typeof b64 !== 'string' || b64.length > 400000 || busy >= 3) return;
    busy++;
    try {
      const ogg = await encode(opts.ffmpeg, Buffer.from(b64, 'base64'));
      if (ogg) onChunk(ogg.toString('base64'), fid);
      else if (!opts.warned) {
        opts.warned = true;
        console.log('[audio] ffmpeg (libvorbis) not usable; put ffmpeg.exe next to the exe or set ffmpegPath');
      }
    } finally {
      busy--;
    }
  });
  await page.evaluateOnNewDocument(PAGE_JS);
}


// Single-exe friendly: if no ffmpeg is found, fetch one next to the exe (Windows only, once).
function fetchFfmpeg(dir) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') return resolve(null);
    const dest = path.join(dir, 'ffmpeg.exe');
    const tmp = path.join(process.env.TEMP || dir, 'lb-ffmpeg.zip');
    const ps = "$ErrorActionPreference='Stop';[Net.ServicePointManager]::SecurityProtocol=[Net.SecurityProtocolType]::Tls12;$ProgressPreference='SilentlyContinue';" +
      "Invoke-WebRequest -UseBasicParsing 'https://www.gyan.dev/ffmpeg/builds/ffmpeg-release-essentials.zip' -OutFile '" + tmp + "';" +
      "Add-Type -AssemblyName System.IO.Compression.FileSystem;$z=[IO.Compression.ZipFile]::OpenRead('" + tmp + "');" +
      "$e=$z.Entries|?{$_.FullName -like '*/bin/ffmpeg.exe'}|select -First 1;[IO.Compression.ZipFileExtensions]::ExtractToFile($e,'" + dest + "',$true);$z.Dispose();Remove-Item '" + tmp + "' -Force";
    const p = spawn('powershell', ['-NoProfile', '-NonInteractive', '-Command', ps], { stdio: 'ignore', windowsHide: true });
    p.on('error', () => resolve(null));
    p.on('close', () => resolve(fs.existsSync(dest) ? dest : null));
  });
}

module.exports = { attach, findFfmpeg, fetchFfmpeg };
