// Background music composed live with Web Audio (moved unchanged from v1.0).
/* ---------- Jukebox: background music composed live with Web Audio ----------
   Each track: chords, tempo, instruments and drum patterns. Melodies are generated
   from the track's chords (seeded, so a track always sounds the same).
   Tracks play in random order, each ~1.5–2 minutes, then the next one starts. */
export function Jukebox(cfg){
  const SC={major:[0,2,4,5,7,9,11],minor:[0,2,3,5,7,8,10],dorian:[0,2,3,5,7,9,10],mixo:[0,2,4,5,7,9,10],harm:[0,2,3,5,7,8,11]};
  const Q={maj:[0,4,7],min:[0,3,7],maj7:[0,4,7,11],m7:[0,3,7,10],'7':[0,4,7,10],m7b5:[0,3,6,10],sus:[0,5,7],add9:[0,4,7,14],m9:[0,3,7,10,14],'6':[0,4,7,9],dim:[0,3,6],maj9:[0,4,7,11,14]};
  let ctx=null,out,bus,rev,noiseBuf,on=false,timer=null,T=null,step=0,nextT=0,last=-1,fade=null,prevVoicing=null;
  const mtof=m=>440*Math.pow(2,(m-69)/12);
  function rng(seed){let s=seed>>>0||1;return()=>{s^=s<<13;s^=s>>>17;s^=s<<5;return ((s>>>0)%100000)/100000;};}
  function ensure(){if(ctx)return true;const AC=window.AudioContext||window.webkitAudioContext;if(!AC)return false;
    try{ctx=new AC();}catch(e){return false;}
    out=ctx.createGain();out.gain.value=cfg.volume??.3;const comp=ctx.createDynamicsCompressor();comp.threshold.value=-18;comp.ratio.value=3;out.connect(comp);comp.connect(ctx.destination);if(cfg.tap)cfg.tap(ctx,comp);
    bus=ctx.createGain();bus.connect(out);
    rev=ctx.createConvolver();const len=ctx.sampleRate*2.4,imp=ctx.createBuffer(2,len,ctx.sampleRate);
    for(let c=0;c<2;c++){const d=imp.getChannelData(c);for(let i=0;i<len;i++)d[i]=(Math.random()*2-1)*Math.pow(1-i/len,3.2);}
    rev.buffer=imp;const wet=ctx.createGain();wet.gain.value=cfg.reverb??.28;rev.connect(wet);wet.connect(out);
    const nl=ctx.sampleRate;noiseBuf=ctx.createBuffer(1,nl,ctx.sampleRate);const nd=noiseBuf.getChannelData(0);for(let i=0;i<nl;i++)nd[i]=Math.random()*2-1;
    document.addEventListener('visibilitychange',()=>{if(!ctx)return;if(document.hidden)ctx.suspend();else if(on)ctx.resume();});
    return true;}
  /* ---- instruments ---- */
  function env(g,t,a,peak,dur,rel){g.gain.setValueAtTime(0,t);g.gain.linearRampToValueAtTime(peak,t+a);g.gain.setTargetAtTime(0,t+Math.max(a,dur),rel);}
  function osc(type,f,t,end,det=0){const o=ctx.createOscillator();o.type=type;o.frequency.setValueAtTime(f,t);o.detune.value=det;o.start(t);o.stop(end);return o;}
  function lp(f,q=.7){const b=ctx.createBiquadFilter();b.type='lowpass';b.frequency.value=f;b.Q.value=q;return b;}
  function send(node,amt){node.connect(bus);if(amt){const s=ctx.createGain();s.gain.value=amt;node.connect(s);s.connect(rev);}}
  const INST={
    keys(m,t,d,v){const g=ctx.createGain(),f=lp(2600);env(g,t,.008,v*.16,.02,Math.min(d,1.4)*.5);[['sine',0],['triangle',12]].forEach(([ty,o],i)=>{const n=osc(ty,mtof(m+o),t,t+d+2);const gg=ctx.createGain();gg.gain.value=i?.25:1;n.connect(gg);gg.connect(f);});f.connect(g);send(g,.35);},
    piano(m,t,d,v){const g=ctx.createGain(),f=lp(3200);env(g,t,.004,v*.2,.01,Math.min(d+.3,2)*.42);[['triangle',0,1],['sine',12,.35],['sine',19,.08]].forEach(([ty,o,a])=>{const n=osc(ty,mtof(m+o),t,t+d+3);const gg=ctx.createGain();gg.gain.value=a;n.connect(gg);gg.connect(f);});f.connect(g);send(g,.45);},
    harpsi(m,t,d,v){const g=ctx.createGain(),f=lp(4200,1.2);env(g,t,.002,v*.1,.01,.28);[0,12].forEach((o,i)=>{const n=osc('sawtooth',mtof(m+o),t,t+1.6,i?4:-4);n.connect(f);});f.connect(g);send(g,.35);},
    pad(m,t,d,v){const g=ctx.createGain(),f=lp(1100);env(g,t,.5,v*.07,d,.6);[-8,8].forEach(det=>osc('sawtooth',mtof(m),t,t+d+3,det).connect(f));f.connect(g);send(g,.6);},
    strings(m,t,d,v){const g=ctx.createGain(),f=lp(2000);env(g,t,.32,v*.06,d,.45);const lfo=ctx.createOscillator(),lg=ctx.createGain();lfo.frequency.value=5.2;lg.gain.value=6;lfo.connect(lg);lfo.start(t);lfo.stop(t+d+3);
      [-6,0,7].forEach(det=>{const n=osc('sawtooth',mtof(m),t,t+d+3,det);lg.connect(n.detune);n.connect(f);});f.connect(g);send(g,.7);},
    bass(m,t,d,v){const g=ctx.createGain(),f=lp(520);env(g,t,.01,v*.3,d*.8,.08);osc('triangle',mtof(m),t,t+d+.6).connect(f);const s=osc('sine',mtof(m-12),t,t+d+.6);const sg=ctx.createGain();sg.gain.value=.6;s.connect(sg);sg.connect(f);f.connect(g);send(g,0);},
    synthbass(m,t,d,v){const g=ctx.createGain(),f=lp(300,6);f.frequency.setValueAtTime(1800,t);f.frequency.exponentialRampToValueAtTime(260,t+.18);env(g,t,.005,v*.2,d*.7,.06);osc('square',mtof(m),t,t+d+.5).connect(f);f.connect(g);send(g,0);},
    pluck(m,t,d,v){const g=ctx.createGain(),f=lp(400,3);f.frequency.setValueAtTime(3800,t);f.frequency.exponentialRampToValueAtTime(500,t+.25);env(g,t,.004,v*.12,.02,.22);osc('sawtooth',mtof(m),t,t+1.4).connect(f);f.connect(g);send(g,.4);},
    lead(m,t,d,v){const g=ctx.createGain(),f=lp(2600);env(g,t,.02,v*.07,d*.9,.12);const n=osc('square',mtof(m),t,t+d+1);const lfo=ctx.createOscillator(),lg=ctx.createGain();lfo.frequency.value=5.5;lg.gain.value=10;lfo.connect(lg);lg.connect(n.detune);lfo.start(t+.15);lfo.stop(t+d+1);n.connect(f);f.connect(g);send(g,.3);},
    chip(m,t,d,v){const g=ctx.createGain();env(g,t,.003,v*.055,d*.85,.03);osc('square',mtof(m),t,t+d+.4).connect(g);send(g,.15);},
    bell(m,t,d,v){const g=ctx.createGain();env(g,t,.003,v*.1,.01,.9);const c=osc('sine',mtof(m),t,t+4),mo=osc('sine',mtof(m)*3.5,t,t+4),mg=ctx.createGain();mg.gain.setValueAtTime(mtof(m)*1.2,t);mg.gain.exponentialRampToValueAtTime(1,t+1.5);mo.connect(mg);mg.connect(c.frequency);c.connect(g);send(g,.55);},
    guitar(m,t,d,v){const g=ctx.createGain(),f=lp(2200,1);f.frequency.setValueAtTime(3000,t);f.frequency.exponentialRampToValueAtTime(900,t+.4);env(g,t,.003,v*.11,.02,.4);[['triangle',0],['sawtooth',0]].forEach(([ty],i)=>{const n=osc(ty,mtof(m),t,t+2,i?3:0);const gg=ctx.createGain();gg.gain.value=i?.25:1;n.connect(gg);gg.connect(f);});f.connect(g);send(g,.35);}};
  function noise(t,dur,type,freq,v,q=1){const s=ctx.createBufferSource(),f=ctx.createBiquadFilter(),g=ctx.createGain();s.buffer=noiseBuf;f.type=type;f.frequency.value=freq;f.Q.value=q;
    g.gain.setValueAtTime(v,t);g.gain.exponentialRampToValueAtTime(.0001,t+dur);s.connect(f);f.connect(g);send(g,.08);s.start(t,Math.random()*.5);s.stop(t+dur+.02);}
  const DRUM={k(t,v){const g=ctx.createGain(),o=osc('sine',150,t,t+.5);o.frequency.exponentialRampToValueAtTime(42,t+.16);g.gain.setValueAtTime(v*.55,t);g.gain.exponentialRampToValueAtTime(.0001,t+.38);o.connect(g);g.connect(bus);},
    s(t,v){noise(t,.16,'bandpass',1900,v*.22,.8);const g=ctx.createGain(),o=osc('triangle',190,t,t+.2);g.gain.setValueAtTime(v*.12,t);g.gain.exponentialRampToValueAtTime(.0001,t+.1);o.connect(g);g.connect(bus);},
    c(t,v){[0,.012,.024].forEach(d=>noise(t+d,.1,'bandpass',1400,v*.18,1.4));},
    h(t,v){noise(t,.04,'highpass',8000,v*.07);},
    o(t,v){noise(t,.26,'highpass',7000,v*.06);},
    r(t,v){noise(t,.03,'bandpass',3200,v*.16,4);const g=ctx.createGain(),o=osc('square',820,t,t+.05);g.gain.setValueAtTime(v*.03,t);g.gain.exponentialRampToValueAtTime(.0001,t+.03);o.connect(g);g.connect(bus);},
    z(t,v){noise(t,.05,'highpass',6000,v*.05);}, /* shaker */
    b(t,v){const g=ctx.createGain(),o=osc('sine',90,t,t+.9);o.frequency.exponentialRampToValueAtTime(55,t+.5);g.gain.setValueAtTime(v*.25,t);g.gain.exponentialRampToValueAtTime(.0001,t+.8);o.connect(g);send(g,.4);}}; /* soft timpani */
  /* ---- composition ---- */
  function build(tr,seed){const r=rng(seed),scale=SC[tr.scale||'major'],root=tr.key;
    const chords=tr.prog.map(([off,q])=>({root:root+off,tones:Q[q].map(i=>root+off+i)}));
    const degToMidi=d=>{const o=Math.floor(d/7),i=((d%7)+7)%7;return root+12+12*o+scale[i];};
    /* two 2-bar motifs on a 16th grid: [step, len, degree] */
    const style=tr.mel||{};const dens=style.density??.45,rhythm=style.rhythm||'mid';
    const grid=rhythm==='slow'?4:rhythm==='busy'?2:2;
    function motif(){const notes=[];let deg=Math.floor(r()*5)+2;
      for(let s=0;s<32;s+=grid){const strong=s%8===0;if(!strong&&r()>dens)continue;if(strong&&s%16!==0&&r()<.25)continue;
        deg+=Math.round((r()-.5)*(r()<.2?6:3));deg=Math.max(-1,Math.min(10,deg));
        let len=grid;while(s+len<32&&r()<(rhythm==='slow'?.6:.35))len+=grid;notes.push([s,len,deg]);s+=len-grid;}
      return notes;}
    const M=[motif(),motif()];
    const B=[motif(),motif()];
    return {chords,degToMidi,M,B};}
  function snap(m,tones){let best=m,bd=99;for(const t of tones)for(let o=-24;o<=36;o+=12){const c=t+o,d=Math.abs(c-m);if(d<bd){bd=d;best=c;}}return best;}
  function voicing(tones){/* keep chords near middle C, close to the previous one */
    const base=tones.map(t=>{let n=t;while(n<55)n+=12;while(n>67)n-=12;return n;}).sort((a,b)=>a-b);
    let best=base,bs=1e9;for(let inv=0;inv<base.length;inv++){const v=base.map((n,i)=>i<inv?n+12:n).sort((a,b)=>a-b);const sc=prevVoicing?v.reduce((a,n,i)=>a+Math.abs(n-(prevVoicing[i]??n)),0):Math.abs(v[0]-60);if(sc<bs){bs=sc;best=v;}}
    prevVoicing=best;return best;}
  const FORM=[['intro',4],['A',8],['A',8],['B',8],['A',8],['outro',4]];
  function sectionAt(bar){let b=bar;for(const [name,len] of FORM){if(b<len)return {name,bar:b};b-=len;}return null;}
  function playStep(t){const tr=T.tr,S=T.S,bar=Math.floor(step/16),st=step%16,sec=sectionAt(bar);if(!sec){T.done=true;return;}
    const dur16=60/tr.bpm/4,ch=S.chords[sec.bar%S.chords.length],full=sec.name==='A'||sec.name==='B';
    const tt=t+(st%2?(tr.swing||0)*dur16:0);
    const vEnd=sec.name==='outro'?Math.max(.15,1-sec.bar/4):1,vIn=sec.name==='intro'?.6+sec.bar*.1:1,vel=vEnd*vIn;
    /* chords */
    const cp=tr.chordPat||'x...............';if(cp[st]==='x'){let len=1;while(st+len<16&&cp[st+len]!=='x')len++;const v=voicing(ch.tones);v.forEach(n=>INST[tr.chord](n,tt,len*dur16,vel*(tr.chordVol??1)));}
    /* arpeggio */
    if(tr.arp&&tr.arpPat){const a=tr.arpPat[st%tr.arpPat.length];if(a!=='.'&&a!==undefined){const v=voicing(ch.tones);prevVoicing=v;const n=v[(+a)%v.length]+(tr.arpOct??12);INST[tr.arp](n,tt,dur16*2,vel*.8*(tr.arpVol??1));}}
    /* bass */
    if(tr.bass&&sec.name!=='intro'||tr.bass&&sec.bar>=2){const bp=tr.bassPat||'x.......x.......',b=bp[st];
      if(b&&b!=='.'){const off=b==='5'?7:b==='8'?12:b==='3'?ch.tones[1]-ch.root:0;let len=1;while(st+len<16&&bp[st+len]==='.')len++;INST[tr.bass](ch.root-24+(tr.bassOct??0)+off,tt,len*dur16,vel);}}
    /* drums */
    if(tr.drums&&(full||sec.name==='intro'&&sec.bar>=2)){const half=sec.name==='B'&&tr.breakdown!==false;
      for(const [k,pat] of Object.entries(tr.drums)){if(half&&k==='k'&&st%8)continue;if(half&&(k==='h'||k==='o')&&st%4)continue;if(sec.name==='intro'&&k!=='h'&&k!=='z'&&k!=='r')continue;
        const c=pat[st%pat.length];if(c&&c!=='.')DRUM[k](tt,(c==='X'?1:.7)*vel);}
      if(full&&sec.bar%8===7&&st>=12&&tr.fill!==false)DRUM.s(tt,.5);}
    /* melody */
    if(tr.lead&&full){const mot=(sec.name==='B'?S.B:S.M)[Math.floor(sec.bar/2)%2],pos=(sec.bar%2)*16+st;
      for(const [s,len,deg] of mot)if(s===pos){let m=S.degToMidi(deg+(sec.name==='B'?2:0))+(tr.leadOct??0);if(st%4===0)m=snap(m,ch.tones.map(x=>x+12+(tr.leadOct??0)));INST[tr.lead](m,tt,len*dur16*.95,vel*(tr.leadVol??1));}}
    /* counter bells in B */
    if(tr.sparkle&&sec.name==='B'&&st===0&&sec.bar%2===0){INST[tr.sparkle](ch.tones[2]+24,tt+dur16*6,dur16*4,.6);}
  }
  function tick(){if(!T)return;while(nextT<ctx.currentTime+.18){if(T.done){scheduleNext(1.2);return;}playStep(nextT);step++;nextT+=60/T.tr.bpm/4;}}
  function pickTrack(){const n=cfg.tracks.length;let i;do i=Math.floor(Math.random()*n);while(n>1&&i===last);last=i;return i;}
  function startTrack(i){const tr=cfg.tracks[i];T={tr,S:build(tr,(i+1)*7919+(cfg.seed||1)),done:false};step=0;prevVoicing=null;nextT=ctx.currentTime+.12;
    bus.gain.cancelScheduledValues(ctx.currentTime);bus.gain.setValueAtTime(tr.gain||1,ctx.currentTime);if(cfg.onTrack)cfg.onTrack(tr.title,tr);}
  function scheduleNext(gap){const id=T;T=null;clearTimeout(fade);fade=setTimeout(()=>{if(on&&!T)startTrack(pickTrack());},gap*1000);}
  return {
    start(){if(!ensure())return;if(ctx.state==='suspended')ctx.resume().catch(()=>{});if(on&&(T||fade))return;on=true;if(!timer)timer=setInterval(tick,40);if(!T)startTrack(pickTrack());},
    stop(){on=false;if(!ctx)return;const now=ctx.currentTime;bus.gain.setTargetAtTime(0,now,.15);T=null;clearTimeout(fade);fade=null;setTimeout(()=>{if(!on&&ctx)ctx.suspend();},600);},
    next(){if(!on||!ctx)return;const now=ctx.currentTime;bus.gain.setTargetAtTime(0,now,.12);T=null;clearTimeout(fade);fade=setTimeout(()=>{if(on)startTrack(pickTrack());},500);},
    setVolume(v){cfg.volume=v;if(out)out.gain.setTargetAtTime(v,ctx.currentTime,.1);},
    jump(bar){step=bar*16;},
    get playing(){return on;},get title(){return T?T.tr.title:'';},tracks:cfg.tracks};
}
