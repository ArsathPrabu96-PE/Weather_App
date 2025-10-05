// Simple weather app using OpenWeatherMap API
// Stores API key in localStorage. If none, prompts the user.

// Suppress noisy extension messaging errors (workaround for console spam)
window.addEventListener('unhandledrejection', (event) => {
  try {
    const reason = event.reason || '';
    const msg = (reason && reason.message) ? reason.message : String(reason);
    if (msg && msg.includes('Could not establish connection. Receiving end does not exist.')) {
      event.preventDefault();
    }
  } catch (e) { /* ignore */ }
});
window.addEventListener('error', (e) => {
  try {
    if (e && e.filename && e.filename.startsWith('chrome-extension://')) {
      e.preventDefault();
    }
  } catch (err) { /* ignore */ }
});

const apiKeyKey = 'OPENWEATHER_API_KEY';
const cacheKeyPrefix = 'owm_cache_';
const cacheTTL = 1000 * 60 * 5; // 5 minutes

const qs = sel => document.querySelector(sel);
const form = qs('#searchForm');
const cityInput = qs('#cityInput');
const geoBtn = qs('#geoBtn');
const result = qs('#result');
const errorEl = qs('#error');

const cityName = qs('#cityName');
const tempEl = qs('#temp');
const descEl = qs('#desc');
const humidityEl = qs('#humidity');
const windEl = qs('#wind');
const iconEl = qs('#icon');
const forecastSection = qs('#forecast');
const forecastList = qs('#forecastList');

// settings modal
const settingsModal = qs('#settingsModal');
const openSettings = qs('#openSettings');
const closeSettings = qs('#closeSettings');
const apiKeyInput = qs('#apiKeyInput');
const saveKeyBtn = qs('#saveKey');
const clearKeyBtn = qs('#clearKey');
const keyStatus = qs('#keyStatus');
const settingsStatus = qs('#settingsStatus');
const animSpeed = qs('#animSpeed');
const animEasing = qs('#animEasing');
const enableTempTween = qs('#enableTempTween');
const enableIconAnim = qs('#enableIconAnim');

const animConfigKey = 'APP_ANIM_CONFIG_V1';

const saveSettingsBtn = qs('#saveSettings');
const removeBgBtn = qs('#removeBgBtn');
const compactModeEl = qs('#compactMode');

// Validation helpers (global so multiple handlers can use them)
function validateEasing(val){
  if(!val) return true;
  const named = /^(linear|ease|ease-in|ease-out|ease-in-out)$/;
  if(named.test(val)) return true;
  const parts = val.split(',').map(s=>s.trim());
  if(parts.length !== 4) return false;
  return parts.every(p=>{ const n = Number(p); return !Number.isNaN(n) && n>=-2 && n<=2; });
}
function validateDuration(val){ const n = Number(val); return !Number.isNaN(n) && n>=0.1 && n<=5.0; }

function loadAnimConfig(){
  try{
    const raw = localStorage.getItem(animConfigKey);
    if(!raw) return {speed:'normal', easing:'ease-in-out', temp:true, icon:true};
    return JSON.parse(raw);
  }catch(e){ return {speed:'normal', easing:'ease-in-out', temp:true, icon:true}; }
}
function saveAnimConfig(cfg){
  try{ localStorage.setItem(animConfigKey, JSON.stringify(cfg)); }catch(e){}
}
function applyAnimConfig(cfg){
  const root = document.documentElement;
  // duration
  let dur = '0.4s';
  if(cfg.customDuration) dur = (parseFloat(cfg.customDuration) || 0.4) + 's';
  else if(cfg.speed === 'fast') dur = '0.18s';
  else if(cfg.speed === 'slow') dur = '0.8s';
  root.style.setProperty('--anim-duration', dur);
  // easing
  if(cfg.customEasing && cfg.customEasing.trim()){ root.style.setProperty('--anim-easing', `cubic-bezier(${cfg.customEasing})`); }
  else if(cfg.easing === 'cubic') root.style.setProperty('--anim-easing','cubic-bezier(.2,.9,.2,1)');
  else root.style.setProperty('--anim-easing', cfg.easing || 'ease-in-out');
  enableTempTween.checked = !!cfg.temp;
  enableIconAnim.checked = !!cfg.icon;
  if(cfg.bgImage) applyBackground(cfg.bgImage);
}

// Apply compact mode (hide decorative graphic)
function applyCompactMode(on){
  try{
    const g = qs('#graphic');
    if(!g) return;
    // animate hide/show
    if(on){
      g.classList.add('compact-hidden');
      setTimeout(()=>{ try{ g.style.display='none'; }catch(e){} }, 380);
    } else {
      g.style.display = '';
      requestAnimationFrame(()=> g.classList.remove('compact-hidden'));
    }
  }catch(e){}
}

// Live-report helpers: refresh controls and background classes
const refreshBtn = qs('#refreshBtn');
const autoRefreshEl = qs('#autoRefresh');
const refreshIntervalEl = qs('#refreshInterval');
let _autoRefreshTimer = null;

function formatTime(ts){
  if(!ts) return '—';
  const d = new Date(ts);
  return d.toLocaleString();
}

function setLastUpdated(ts){
  const el = qs('#lastUpdated');
  if(!el) return;
  el.textContent = 'Last updated: ' + formatTime(ts);
}

function startAutoRefresh(){
  stopAutoRefresh();
  const ms = Number(refreshIntervalEl.value) || 300000;
  _autoRefreshTimer = setInterval(()=>{
    // refresh using last city or geolocation
    const last = localStorage.getItem('last_city');
    if(last) fetchWeatherByCity(last); else {
      // do nothing if no last city
    }
  }, ms);
  try{ document.body.classList.add('live-mode'); }catch(e){}
  try{ const b = qs('.live-badge'); if(b){ b.style.display = ''; } }catch(e){}
}
function stopAutoRefresh(){
  if(_autoRefreshTimer){ clearInterval(_autoRefreshTimer); _autoRefreshTimer = null; }
  try{ document.body.classList.remove('live-mode'); }catch(e){}
  try{ const b = qs('.live-badge'); if(b){ b.style.display = 'none'; } }catch(e){}
}

// set subtle page background class based on weather and night/day
function setWeatherBackgroundClass(data){
  try{
    const body = document.body;
    body.classList.remove('bg-clear','bg-cloud','bg-rain','bg-snow','bg-storm','bg-night');
    const w = data && data.weather && data.weather[0] && data.weather[0].main ? data.weather[0].main.toLowerCase() : '';
    const icon = data && data.weather && data.weather[0] && data.weather[0].icon ? data.weather[0].icon : '';
    const isNight = icon.endsWith && icon.endsWith('n');
    if(isNight) body.classList.add('bg-night');
    if(w.includes('clear')) body.classList.add(isNight ? 'bg-night' : 'bg-clear');
    else if(w.includes('cloud')) body.classList.add('bg-cloud');
    else if(w.includes('rain') || w.includes('drizzle')) body.classList.add('bg-rain');
    else if(w.includes('snow')) body.classList.add('bg-snow');
    else if(w.includes('thunder')) body.classList.add('bg-storm');
    else body.classList.add('bg-cloud');
  }catch(e){ /* ignore */ }
}

/* Weather effects (canvas-based): rain, snow, mist */
const canvas = qs('#weatherCanvas');
const ctx = canvas && canvas.getContext ? canvas.getContext('2d') : null;
let effects = { running:false, type:null, particles:[] };

function resizeCanvas(){
  if(!canvas) return;
  canvas.width = window.innerWidth * devicePixelRatio;
  canvas.height = window.innerHeight * devicePixelRatio;
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
  if(ctx) ctx.scale(devicePixelRatio, devicePixelRatio);
}
window.addEventListener('resize', ()=>{ try{ resizeCanvas(); }catch(e){} });
resizeCanvas();

function startEffects(type){
  if(!ctx) return;
  stopEffects();
  effects.running = true; effects.type = type; effects.particles = [];
  // reset splashes
  effects.splashRipples = [];
  effects.splashDrops = [];
  const cfg = loadEffectsConfig();
  // read performance mode and apply scale
  effects.perfMode = perfModeEnabled();
  // apply rain visuals if needed
  if(type === 'rain'){ try{ applyRainVisuals(cfg.intensity || 1); }catch(e){} }
  // spawn particles per type using config intensity/density
  const spawn = ()=>{
    if(!effects.running) return;
    const intensity = cfg.intensity || 1; // 0.2..3
    const perfScale = effects.perfMode ? 0.5 : 1;
    if(effects.type === 'rain'){
      const count = Math.max(1, Math.round((6 * intensity * perfScale)));
      for(let i=0;i<count;i++){
        // depth (z) 0..1, bias toward closer drops for realism
        const z = Math.pow(Math.random(), 0.9);
        const depthScale = 0.6 + z * 1.6; // close drops fall faster and look bigger
        const baseVy = (3 + Math.random()*5) * (0.7 + intensity*0.4) * perfScale;
        const vy = baseVy * depthScale;
        const len = Math.max(6, (6 + Math.random()*12) * (0.6 + z*1.8));
        const lineWidth = Math.max(0.6, (cfg.lineWidth || 1.2) * (0.5 + z*1.2));
        const alpha = (cfg.alpha || (0.5 + Math.random()*0.5)) * (0.4 + z*0.9);
        const vx = (Math.random()*0.6-0.3) * (cfg.windFactor||1) * (0.6 + z*0.8);
        effects.particles.push({x: Math.random()*window.innerWidth, y:-10 - Math.random()*200, vx: vx, vy: vy, len: len, alpha: alpha, z: z, lineWidth: lineWidth});
      }
    } else if(effects.type === 'snow'){
      const count = Math.max(1, Math.round((4 * intensity * perfScale)));
      for(let i=0;i<count;i++) effects.particles.push({x: Math.random()*window.innerWidth, y:-10 - Math.random()*200, vx: (Math.random()*0.6-0.3)*(cfg.windFactor||1), vy: (0.5+Math.random()*1.4) * (0.8 + intensity*0.3) * perfScale, r:(cfg.snowSize||1)+Math.random()*2, alpha:cfg.alpha || 0.7});
    } else if(effects.type === 'mist'){
      const count = Math.max(1, Math.round((2 * intensity * perfScale)));
      for(let i=0;i<count;i++) effects.particles.push({x: Math.random()*window.innerWidth, y: Math.random()*window.innerHeight, vx: Math.random()*0.2-0.1, vy:0, r:(cfg.mistSize||60)+Math.random()*(cfg.mistSize||120), alpha:cfg.alpha || (0.03+Math.random()*0.06)});
    }
    // slow spawning a bit in perf mode
    const baseDelay = Math.max(80, 220 - (intensity*60)) + Math.random()*200;
    const delay = effects.perfMode ? Math.round(baseDelay * 1.6) : baseDelay;
    setTimeout(spawn, delay);
  };
  spawn();
  effects._anim = requestAnimationFrame(renderEffects);
}

function applyRainVisuals(intensity){
  try{
    // reduce intensity slightly when performance mode is active
    const perf = perfModeEnabled();
    if(perf) intensity = Math.max(0.2, intensity * 0.6);
    // map intensity (0.2..3) to spacing (larger spacing = fewer droplets), streak speed and opacity
    const s = Math.max(10, Math.round(40 - (intensity * 10))); // lower spacing => denser
    const streakSpeed = Math.max(0.7, 2.4 - (intensity * 0.5));
    const streakOpacity = Math.min(0.6, 0.15 + intensity * 0.12);
    const dropletOpacity = Math.min(1, 0.6 + intensity * 0.2);
    document.documentElement.style.setProperty('--rain-spacing', s + 'px');
    document.documentElement.style.setProperty('--rain-streak-speed', streakSpeed + 's');
    document.documentElement.style.setProperty('--rain-streak-opacity', String(streakOpacity));
    document.documentElement.style.setProperty('--rain-droplet-opacity', String(dropletOpacity));
    // apply heavy class if intensity high
    if(intensity > 1.6) document.body.classList.add('rain-heavy'); else document.body.classList.remove('rain-heavy');
  }catch(e){}
}

function stopEffects(){
  effects.running = false; effects.type = null; effects.particles = [];
  effects.splashRipples = [];
  effects.splashDrops = [];
  if(effects._previewCfg) effects._previewCfg = null;
  if(effects._anim) cancelAnimationFrame(effects._anim);
  if(ctx){ ctx.clearRect(0,0,canvas.width, canvas.height); }
}

function renderEffects(){
  if(!ctx) return;
  ctx.clearRect(0,0,canvas.width, canvas.height);
  const dpr = devicePixelRatio || 1;
  // draw particles in CSS pixels
  ctx.save(); ctx.scale(1/dpr,1/dpr);
  const cfg = loadEffectsConfig();
  if(effects.type === 'rain'){
    // draw rain streaks with motion blur gradient
    effects.particles.forEach((p,i)=>{
      const color = cfg.color || 'rgba(200,230,255,0.95)';
      const startX = p.x, startY = p.y;
      const endX = p.x + p.vx * Math.min(8, p.len * 0.6);
      const endY = p.y + p.len;
      // create gradient from tail to head for motion blur
      let grad = null;
      try{ grad = ctx.createLinearGradient(startX, startY, endX, endY); grad.addColorStop(0, `rgba(200,230,255,${Math.max(0, (p.alpha||0.6)*0.05)})`); grad.addColorStop(0.6, `rgba(200,230,255,${Math.max(0, (p.alpha||0.6)*0.25)})`); grad.addColorStop(1, `rgba(200,230,255,${p.alpha||0.8})`); }catch(e){ grad = color; }
      ctx.strokeStyle = grad;
      ctx.lineWidth = p.lineWidth || (cfg.lineWidth || 1.2);
      ctx.lineCap = 'round';
      ctx.beginPath(); ctx.moveTo(startX, startY); ctx.lineTo(endX, endY); ctx.stroke();
      // update physics
      p.x += p.vx; p.y += p.vy + (cfg.gravity||1.2);
      // spawn splash ripples/drops when hitting bottom
      if(cfg.splashes && !p._splashed && p.y > window.innerHeight - 6){
        p._splashed = true;
        // energy proportional to vertical velocity and depth
        const energy = Math.min(1.6, Math.abs(p.vy) / 8 * (0.6 + p.z));
        const maxR = 4 + energy * (8 + Math.random()*8);
        effects.splashRipples.push({x: p.x, y: window.innerHeight - 3, r: 0, maxR: maxR, alpha: 0.95, energy: energy});
        // droplets
        const drops = Math.max(1, Math.round((2 * (cfg.intensity||1))));
        const dropCount = effects.perfMode ? Math.max(1, Math.round(drops * 0.45)) : drops;
        for(let d=0; d<dropCount; d++){
          const ang = -Math.PI/2 + (Math.random()*0.8-0.4);
          const speed = (1.2 + Math.random()*2.2) * (0.7 + energy);
          effects.splashDrops.push({x: p.x + (Math.random()*10-5), y: window.innerHeight - 6, vx: Math.cos(ang)*speed*0.6, vy: Math.sin(ang)*speed*0.9, life: 18 + Math.random()*14, alpha: 1, size: 1 + Math.random()*1.6});
        }
      }
      if(p.y > window.innerHeight + 30){ effects.particles.splice(i,1); }
    });
    // update and draw splash drops (small droplets)
    for(let si = effects.splashDrops.length-1; si>=0; si--){
      const s = effects.splashDrops[si];
      ctx.beginPath(); ctx.fillStyle = `rgba(200,230,255,${s.alpha*0.95})`; ctx.arc(s.x, s.y, s.size || 1.2, 0, Math.PI*2); ctx.fill();
      s.x += s.vx; s.y += s.vy; s.vy += 0.18; s.life -= 1; s.alpha -= 0.045;
      if(s.life <= 0 || s.alpha <= 0) effects.splashDrops.splice(si,1);
    }
    // update and draw elliptical ripples
    for(let ri = effects.splashRipples.length-1; ri>=0; ri--){ const r = effects.splashRipples[ri]; ctx.beginPath(); ctx.ellipse(r.x, r.y, r.r, Math.max(1, r.r*0.45), 0, 0, Math.PI*2); ctx.strokeStyle = `rgba(200,230,255,${r.alpha*0.7})`; ctx.lineWidth = Math.max(0.6, 1 * (0.6 + (r.energy||0))); ctx.stroke(); r.r += 0.8 + (r.energy||0)*0.8; r.alpha -= 0.04; if(r.r > r.maxR || r.alpha <= 0) effects.splashRipples.splice(ri,1); }
  } else if(effects.type === 'snow'){
    ctx.fillStyle = cfg.color || 'rgba(255,255,255,0.9)';
    effects.particles.forEach((p,i)=>{
      ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, Math.PI*2); ctx.fill();
      p.x += p.vx; p.y += p.vy;
      if(p.y > window.innerHeight + 10){ effects.particles.splice(i,1); }
    });
  } else if(effects.type === 'mist'){
    effects.particles.forEach((p,i)=>{
      const g = ctx.createRadialGradient(p.x,p.y,10,p.x,p.y,p.r); g.addColorStop(0, `rgba(255,255,255,${p.alpha})`); g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g; ctx.fillRect(p.x-p.r, p.y-p.r, p.r*2, p.r*2);
      p.x += p.vx;
    });
  }
  ctx.restore();
  effects._anim = requestAnimationFrame(renderEffects);
}

function setWeatherEffects(type, isNight){
  // map types to effects
  if(!effectsEnabled()) { stopEffects(); return; }
  if(!type){ stopEffects(); return; }
  const cfg = loadEffectsConfig();
  if(type.includes('rain') || type.includes('drizzle')) startEffects('rain');
  else if(type.includes('snow')) startEffects('snow');
  else if(type.includes('mist') || type.includes('haze') || type.includes('fog')) startEffects('mist');
  else stopEffects();
}

function effectsEnabled(){ try{ const v = localStorage.getItem('APP_EFFECTS_ENABLED'); if(v===null) return true; return v === '1'; }catch(e){ return true; } }

function perfModeEnabled(){ try{ const v = localStorage.getItem('APP_PERF_MODE'); return v === '1'; }catch(e){ return false; } }

// dev-only trigger for quick testing: starts an effect for `ms` milliseconds without saving settings
function triggerDevEffect(type, ms=5000){
  effects._previewCfg = effects._previewCfg || {};
  // ensure preview config is used
  startEffects(type);
  setTimeout(()=>{ stopEffects(); effects._previewCfg = null; }, ms);
}

/* Effects config persistence */
const EFFECTS_KEY = 'APP_WEATHER_EFFECTS_V1';
function loadEffectsConfig(){
  try{
    const raw = localStorage.getItem(EFFECTS_KEY);
    const base = raw ? JSON.parse(raw) : { intensity:1, color:null, lineWidth:1.5, splashes:true, mistSize:80 };
    if(effects && effects._previewCfg) return Object.assign({}, base, effects._previewCfg);
    return base;
  }catch(e){ return { intensity:1, color:null, lineWidth:1.5, splashes:true, mistSize:80 }; }
}
function saveEffectsConfig(cfg){ try{ localStorage.setItem(EFFECTS_KEY, JSON.stringify(cfg)); }catch(e){} }

/* Inject a small Effects UI into the Settings modal (non-destructive): */
function ensureEffectsUI(){
  const settingsModal = qs('#settingsModal'); if(!settingsModal) return;
  if(qs('#effectsSettings')) return; // already added
  const container = document.createElement('div'); container.id = 'effectsSettings'; container.className = 'modal-section';
  container.innerHTML = `
    <h3>Weather Effects</h3>
    <label style="align-items:center;gap:10px"><input id="effectsEnabled" type="checkbox"> Enable Visual Effects (toggle to save CPU)</label>
    <label style="align-items:center;gap:10px"><input id="effectsPerfMode" type="checkbox"> Performance Mode (reduce particles & effects)</label>
    <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:center">
      <label style="display:flex;align-items:center;gap:8px">Intensity: <input id="effectsIntensity" type="range" min="0.2" max="3" step="0.1"></label>
      <label style="display:flex;align-items:center;gap:8px">Color: <input id="effectsColor" type="color"></label>
      <label style="display:flex;align-items:center;gap:8px">Line width (rain): <input id="effectsLineWidth" type="number" step="0.1" min="0.5" max="4"></label>
      <label style="display:flex;align-items:center;gap:8px">Splashes: <input id="effectsSplashes" type="checkbox"></label>
    </div>
    <div style="margin-top:.5rem"><button id="effectsPreview">Preview</button> <button id="effectsStop">Stop</button> <button id="effectsSave">Save</button></div>
    <div style="margin-top:.5rem">Presets: <button id="presetSubtle">Subtle</button> <button id="presetNormal">Normal</button> <button id="presetHeavy">Heavy</button></div>
    <div id="effectsDevArea" style="margin-top:.5rem;display:none">Dev: <button id="devTriggerRain">Rain</button> <button id="devTriggerSnow">Snow</button> <button id="devTriggerMist">Mist</button></div>
  `;
  // prefer to insert effects UI into the right column if present
  const rightCol = qs('#settingsModal .right-col');
  const body = rightCol || qs('#settingsModal .modal-content') || settingsModal;
  body.appendChild(container);
  // populate values
  const cfg = loadEffectsConfig();
  // enable toggle
  const enKey = 'APP_EFFECTS_ENABLED';
  const enabled = (()=>{ try{ const v = localStorage.getItem(enKey); if(v===null) return true; return v === '1'; }catch(e){ return true; } })();
  const enEl = qs('#effectsEnabled'); if(enEl) enEl.checked = enabled;
  enEl && enEl.addEventListener('change', ()=>{ try{ localStorage.setItem(enKey, enEl.checked ? '1' : '0'); }catch(e){} if(!enEl.checked) stopEffects(); else { /* no-op */ } });
  // performance mode
  const perfKey = 'APP_PERF_MODE';
  const perfEnabled = (()=>{ try{ const v = localStorage.getItem(perfKey); if(v===null) return false; return v === '1'; }catch(e){ return false; } })();
  const perfEl = qs('#effectsPerfMode'); if(perfEl) perfEl.checked = perfEnabled;
  perfEl && perfEl.addEventListener('change', ()=>{ try{ localStorage.setItem(perfKey, perfEl.checked ? '1' : '0'); }catch(e){} });
  qs('#effectsIntensity').value = cfg.intensity || 1;
  qs('#effectsColor').value = cfg.color || '#c8e6ff';
  qs('#effectsLineWidth').value = cfg.lineWidth || 1.5;
  qs('#effectsSplashes').checked = cfg.splashes !== false;

  qs('#effectsPreview').addEventListener('click', ()=>{
    const temp = { intensity: parseFloat(qs('#effectsIntensity').value), color: qs('#effectsColor').value, lineWidth: parseFloat(qs('#effectsLineWidth').value), splashes: qs('#effectsSplashes').checked };
    // apply as non-persistent preview
    effects._previewCfg = temp;
    try{ applyRainVisuals(temp.intensity); }catch(e){}
    // start a preview of rain for 6s
    startEffects('rain');
    setTimeout(()=>{ effects._previewCfg = null; stopEffects(); }, 6000);
  });
  qs('#effectsStop').addEventListener('click', ()=>{ stopEffects(); });
  qs('#effectsSave').addEventListener('click', ()=>{
    const toSave = { intensity: parseFloat(qs('#effectsIntensity').value), color: qs('#effectsColor').value, lineWidth: parseFloat(qs('#effectsLineWidth').value), splashes: qs('#effectsSplashes').checked, mistSize: loadEffectsConfig().mistSize };
    saveEffectsConfig(toSave);
    try{ applyRainVisuals(toSave.intensity); }catch(e){}
    // reflect immediately if running
    if(effects.running) { stopEffects(); setWeatherEffects(effects.type || 'rain'); }
    alert('Effects saved');
  });
  // presets
  const applyPreset = (p)=>{
    if(p === 'subtle'){
      qs('#effectsIntensity').value = 0.5; qs('#effectsColor').value = '#cfefff'; qs('#effectsLineWidth').value = 1; qs('#effectsSplashes').checked = false;
      try{ applyRainVisuals(0.5); }catch(e){}
    } else if(p === 'normal'){
      qs('#effectsIntensity').value = 1; qs('#effectsColor').value = '#c8e6ff'; qs('#effectsLineWidth').value = 1.5; qs('#effectsSplashes').checked = true;
      try{ applyRainVisuals(1); }catch(e){}
    } else if(p === 'heavy'){
      qs('#effectsIntensity').value = 2.2; qs('#effectsColor').value = '#9fd6ff'; qs('#effectsLineWidth').value = 2.2; qs('#effectsSplashes').checked = true;
      try{ applyRainVisuals(2.2); }catch(e){}
    }
  };
  qs('#presetSubtle').addEventListener('click', ()=> applyPreset('subtle'));
  qs('#presetNormal').addEventListener('click', ()=> applyPreset('normal'));
  qs('#presetHeavy').addEventListener('click', ()=> applyPreset('heavy'));
  // show dev triggers only on localhost (dev-only)
  try{
    const host = window && window.location && window.location.hostname ? window.location.hostname : '';
    if(host === 'localhost' || host === '127.0.0.1' || host === ''){
      const devArea = qs('#effectsDevArea'); if(devArea) devArea.style.display = '';
      qs('#devTriggerRain').addEventListener('click', ()=> triggerDevEffect('rain', 5000));
      qs('#devTriggerSnow').addEventListener('click', ()=> triggerDevEffect('snow', 5000));
      qs('#devTriggerMist').addEventListener('click', ()=> triggerDevEffect('mist', 5000));
    }
  }catch(e){}
}
// ensure it's available when settings open
document.addEventListener('DOMContentLoaded', ()=>{ try{ ensureEffectsUI(); }catch(e){} });

// create LIVE badge (hidden by default) and attach to body
document.addEventListener('DOMContentLoaded', ()=>{
  try{
    if(!qs('.live-badge')){
      const b = document.createElement('div'); b.className = 'live-badge'; b.style.display = 'none';
      b.innerHTML = '<span class="dot"></span><span>LIVE</span>';
      document.body.appendChild(b);
    }
  }catch(e){}
});

// init anim config
document.addEventListener('DOMContentLoaded', ()=>{
  const cfg = loadAnimConfig();
  if(animSpeed) animSpeed.value = cfg.speed || 'normal';
  if(animEasing) animEasing.value = cfg.easing || 'ease-in-out';
  const customE = qs('#customEasing');
  const customD = qs('#customDuration');
  const revealKeyBtn = qs('#revealKeyBtn');
  const bgImageUrl = qs('#bgImageUrl');
  if(customE) customE.value = cfg.customEasing || '';
  if(customD) customD.value = cfg.customDuration || '';
  if(bgImageUrl) bgImageUrl.value = cfg.bgImage || '';
  if(revealKeyBtn) revealKeyBtn.addEventListener('click', ()=>{
    const key = localStorage.getItem(apiKeyKey) || '(not set)';
    const el = keyStatus && keyStatus.querySelector('.ks-value');
    if(el){
      const prev = el.textContent;
      el.textContent = key;
      setTimeout(()=> el.textContent = maskKey(key), 3000);
    }
  });
  applyAnimConfig(cfg);
  // compact mode
  try{ const cm = localStorage.getItem('APP_COMPACT_MODE') === '1'; if(compactModeEl) compactModeEl.checked = cm; applyCompactMode(cm); if(compactModeEl) compactModeEl.addEventListener('change', ()=>{ const on = compactModeEl.checked; try{ localStorage.setItem('APP_COMPACT_MODE', on? '1':'0'); }catch(e){} applyCompactMode(on); }); }catch(e){}
});

// save config on change
if(animSpeed) animSpeed.addEventListener('change', ()=>{ const c = loadAnimConfig(); c.speed = animSpeed.value; saveAnimConfig(c); applyAnimConfig(c); });
if(animEasing) animEasing.addEventListener('change', ()=>{ const c = loadAnimConfig(); c.easing = animEasing.value; saveAnimConfig(c); applyAnimConfig(c); });
if(enableTempTween) enableTempTween.addEventListener('change', ()=>{ const c=loadAnimConfig(); c.temp = enableTempTween.checked; saveAnimConfig(c); applyAnimConfig(c); });
if(enableIconAnim) enableIconAnim.addEventListener('change', ()=>{ const c=loadAnimConfig(); c.icon = enableIconAnim.checked; saveAnimConfig(c); applyAnimConfig(c); });
const customE = qs('#customEasing');
if(customE) customE.addEventListener('input', ()=>{ const c=loadAnimConfig(); c.customEasing = customE.value; saveAnimConfig(c); applyAnimConfig(c); });
const customD = qs('#customDuration');
if(customD) customD.addEventListener('input', ()=>{ const c=loadAnimConfig(); c.customDuration = customD.value; saveAnimConfig(c); applyAnimConfig(c); });
const bgImageUrl = qs('#bgImageUrl');
if(bgImageUrl) bgImageUrl.addEventListener('change', ()=>{ const c=loadAnimConfig(); c.bgImage = bgImageUrl.value; saveAnimConfig(c); applyAnimConfig(c); });

function applyBackground(url){
  try{
    if(!url){ document.body.classList.remove('bg-image'); document.body.style.backgroundImage=''; return; }
    // basic sanitization via URL constructor
    try{
      const u = new URL(url, window.location.href);
      document.body.classList.add('bg-image');
      document.body.style.backgroundImage = `url("${u.href}")`;
    }catch(err){
      console.warn('applyBackground: invalid URL', url);
      // leave UI to the caller to show error
    }
  }catch(e){ console.error('applyBackground', e); }
}

function showError(msg){
  errorEl.textContent = msg;
  errorEl.classList.remove('hidden');
  result.classList.add('hidden');
}
function clearError(){
  errorEl.classList.add('hidden');
  errorEl.textContent = '';
}

function getApiKey(){
  let key = localStorage.getItem(apiKeyKey);
  if(!key){
    // show a gentler prompt via settings modal
    openSettingsModal();
    key = localStorage.getItem(apiKeyKey);
    if(!key) return null;
  }
  return key;
}

function maskKey(k){
  if(!k) return '(not set)';
  if(k.length <= 8) return k.replace(/.(?=.{2})/g, '*');
  return k.slice(0,6) + '••••' + k.slice(-2);
}

// Build API URL: if same-origin (proxy available) use /api/weather, otherwise direct OpenWeather URL with key
function buildApiUrl(params, key){
  try{
    const usesProxy = (location && location.hostname) ? true : false; // assume same origin can proxy
    if(usesProxy){
      const u = new URL('/api/weather', location.origin);
      Object.keys(params).forEach(k=>{ if(typeof params[k] !== 'undefined') u.searchParams.set(k, params[k]); });
      return u.toString();
    }
  }catch(e){}
  // fallback: direct OpenWeather URL
  const u = new URL('https://api.openweathermap.org/data/2.5/weather');
  Object.keys(params).forEach(k=>{ if(typeof params[k] !== 'undefined') u.searchParams.set(k, params[k]); });
  if(key) u.searchParams.set('appid', key);
  return u.toString();
}

// small non-blocking toast helper (reusable)
function hideToast(){
  try{
    const t = qs('#appToast');
    if(!t) return;
    t.classList.remove('show');
    clearTimeout(t._hideTimer);
    t._hideTimer = setTimeout(()=>{ try{ t.remove(); }catch(e){} }, 400);
  }catch(e){}
}

function showToast(msg, ms){
  try{
    // ensure live region exists for screen readers
    let live = qs('#appToastLive');
    if(!live){ live = document.createElement('div'); live.id = 'appToastLive'; live.className = 'visually-hidden'; live.setAttribute('aria-live','polite'); document.body.appendChild(live); }
    // set live region text (will be announced)
    live.textContent = msg;

    // create toast element
    let t = qs('#appToast');
    if(!t){
      t = document.createElement('div'); t.id = 'appToast'; t.className = 'app-toast';
      const span = document.createElement('div'); span.className = 'msg'; t.appendChild(span);
      const btn = document.createElement('button'); btn.className = 'dismiss'; btn.setAttribute('aria-label','Dismiss'); btn.textContent = '✕';
      btn.addEventListener('click', ()=> hideToast());
      t.appendChild(btn);
      document.body.appendChild(t);
    }
    const msgEl = t.querySelector('.msg'); if(msgEl) msgEl.textContent = msg;
    // show
    requestAnimationFrame(()=> t.classList.add('show'));
    if(ms === undefined) ms = 3000;
    clearTimeout(t._hideTimer);
    t._hideTimer = setTimeout(()=> hideToast(), ms);
  }catch(e){ /* swallow */ }
}

// Expose helpers for test environments (CommonJS / Jest)
try{
  if(typeof module !== 'undefined' && module.exports){
    module.exports = Object.assign(module.exports || {}, { reverseGeocode, showToast, hideToast });
  }
}catch(e){}

// Reverse geocode using OpenWeather reverse geocoding (requires same API key)
async function reverseGeocode(lat, lon){
  try{
    const key = getApiKey();
    if(!key) return null;
    // call OpenWeather reverse geocoding: limit=1
    const url = `https://api.openweathermap.org/geo/1.0/reverse?lat=${lat}&lon=${lon}&limit=1&appid=${key}`;
    const res = await fetch(url);
    if(!res.ok) return null;
    const arr = await res.json();
    if(Array.isArray(arr) && arr.length>0){
      const it = arr[0];
      // prefer city, then name, then state/country
      const parts = [];
      if(it.name) parts.push(it.name);
      if(it.state && !parts.includes(it.state)) parts.push(it.state);
      if(it.country) parts.push(it.country);
      return parts.join(', ');
    }
    return null;
  }catch(e){ return null; }
}

function refreshKeyStatus(){
  const stored = localStorage.getItem(apiKeyKey);
  const useKey = stored;
  const el = keyStatus && keyStatus.querySelector('.ks-value');
  if(el){ el.textContent = useKey ? maskKey(useKey) : '(not set)'; }
}

// refresh UI on load
document.addEventListener('DOMContentLoaded', ()=>{
  refreshKeyStatus();
});

function openSettingsModal(){
  apiKeyInput.value = localStorage.getItem(apiKeyKey) || '';
  settingsModal.style.display = 'flex';
  settingsModal.classList.remove('hidden');
  // trigger modal animation
  settingsModal.classList.add('show');
}
function closeSettingsModal(){
  settingsModal.classList.add('hidden');
  settingsModal.classList.remove('show');
  // Also ensure it's not blocking the UI (force hide)
  try{ settingsModal.style.display = 'none'; }catch(e){}
  console.log('Settings modal closed');
}

openSettings.addEventListener('click', openSettingsModal);
closeSettings.addEventListener('click', closeSettingsModal);

saveKeyBtn.addEventListener('click', ()=>{
  const v = apiKeyInput.value && apiKeyInput.value.trim();
  if(v){
    console.log('Attempting to save API key to localStorage');
    try{
      localStorage.setItem(apiKeyKey, v);
      console.log('localStorage.setItem succeeded');
  settingsStatus.textContent = 'Saved.';
  refreshKeyStatus();
  closeSettingsModal();
  clearError();
  try{ cityInput.focus(); }catch(e){}
      // validate in background and update status when done
      (async ()=>{
        settingsStatus.textContent = 'Validating…';
        try{
          const result = await validateApiKey(v);
          if(result && result.ok){
            settingsStatus.textContent = 'Validated: ' + result.summary;
            setTimeout(()=>settingsStatus.textContent = '', 2600);
          } else {
            const m = result && result.message ? result.message : 'validation failed';
            settingsStatus.textContent = 'Validation failed: ' + m;
            setTimeout(()=>settingsStatus.textContent = '', 4000);
          }
        }catch(e){
          settingsStatus.textContent = 'Validation error';
          setTimeout(()=>settingsStatus.textContent = '', 3000);
        }
      })();
    }catch(e){
      console.error('localStorage.setItem failed', e);
      showError('Could not save API key to localStorage: ' + (e && e.message));
    }
  } else {
    showError('API key cannot be empty.');
  }
});

clearKeyBtn.addEventListener('click', ()=>{
  console.log('Attempting to clear API key from localStorage');
  try{
    localStorage.removeItem(apiKeyKey);
    console.log('localStorage.removeItem succeeded');
    apiKeyInput.value = '';
    settingsStatus.textContent = 'Cleared.';
    setTimeout(()=>settingsStatus.textContent = '', 1500);
    refreshKeyStatus();
  }catch(e){
    console.error('localStorage.removeItem failed', e);
    showError('Could not clear API key from localStorage: ' + (e && e.message));
  }
});

// Background preview/apply flow and validation
(() => {
  const bgUrlInput = qs('#bgImageUrl');
  const applyBgBtn = qs('#applyBgBtn');
  const bgPreview = qs('#bgPreview');
  const bgPreviewImg = qs('#bgPreviewImg');
  if(!bgUrlInput || !applyBgBtn || !bgPreview || !bgPreviewImg) return;

  const statusEl = document.createElement('div');
  statusEl.className = 'settings-status';
  bgPreview.appendChild(statusEl);

  function showSettingsStatus(msg, isError){
    statusEl.textContent = msg || '';
    statusEl.style.color = isError ? '#dc2626' : '#10b981';
  }

  applyBgBtn.addEventListener('click', ()=>{
    const url = (bgUrlInput.value || '').trim();
    if(!url){ showSettingsStatus('Please enter an image URL to preview.', true); return; }
    showSettingsStatus('Loading preview...');
    bgPreviewImg.src = '';
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      bgPreviewImg.src = img.src;
      bgPreview.classList.add('has-image');
      showSettingsStatus('Preview loaded — background applied.');
      applyBackground(url);
      try{ localStorage.setItem('APP_LAST_BG', url); }catch(e){}
    };
    img.onerror = () => { showSettingsStatus('Failed to load image. Check the URL or CORS policy.', true); bgPreview.classList.remove('has-image'); };
    img.src = url;
  });

  // easing & duration validation
  const customE = qs('#customEasing');
  const customD = qs('#customDuration');
  function validateEasing(val){
    if(!val) return true;
    const named = /^(linear|ease|ease-in|ease-out|ease-in-out)$/;
    if(named.test(val)) return true;
    const parts = val.split(',').map(s=>s.trim());
    if(parts.length !== 4) return false;
    return parts.every(p=>{ const n = Number(p); return !Number.isNaN(n) && n>=-2 && n<=2; });
  }
  function validateDuration(val){ const n = Number(val); return !Number.isNaN(n) && n>=0.1 && n<=5.0; }

  function showInlineError(el, msg){
    if(!el) return;
    let e = el.nextElementSibling;
    if(!e || !e.classList || !e.classList.contains('settings-status')){ e = document.createElement('div'); e.className='settings-status'; el.parentNode.insertBefore(e, el.nextSibling); }
    e.textContent = msg; e.style.color = '#dc2626';
  }
  function clearInlineError(el){ if(!el) return; let e = el.nextElementSibling; if(e && e.classList && e.classList.contains('settings-status')) e.textContent=''; }

  if(customE) customE.addEventListener('blur', ()=>{ const ok = validateEasing(customE.value.trim()); if(!ok) showInlineError(customE, 'Invalid easing. Use "linear" or four comma-separated numbers like 0.42,0,0.58,1'); else clearInlineError(customE); });
  if(customD) customD.addEventListener('blur', ()=>{ const ok = validateDuration(customD.value.trim()); if(!ok) showInlineError(customD, 'Invalid duration. Use a number between 0.1 and 5.0'); else clearInlineError(customD); });

})();

// Save Settings (atomic validation & commit)
if(saveSettingsBtn){
  saveSettingsBtn.addEventListener('click', async ()=>{
    // collect values
    const keyVal = (apiKeyInput.value || '').trim();
    const bgVal = (qs('#bgImageUrl') && qs('#bgImageUrl').value) ? qs('#bgImageUrl').value.trim() : '';
    const customE = qs('#customEasing') ? qs('#customEasing').value.trim() : '';
    const customD = qs('#customDuration') ? qs('#customDuration').value.trim() : '';
    const speed = animSpeed ? animSpeed.value : 'normal';
    const easing = animEasing ? animEasing.value : 'ease-in-out';
    const tempAnim = enableTempTween ? enableTempTween.checked : true;
    const iconAnim = enableIconAnim ? enableIconAnim.checked : true;

    // validate easing & duration
    const okE = validateEasing(customE);
    const okD = (customD === '' || validateDuration(customD));
    if(!okE || !okD){
      // show consolidated error
      const m = [];
      if(!okE) m.push('Invalid easing');
      if(!okD) m.push('Invalid duration');
      if(settingsStatus){ settingsStatus.textContent = m.join(' — '); settingsStatus.style.color = '#dc2626'; }
      return;
    }

    // Optionally validate API key quickly if provided
    if(keyVal){
      settingsStatus.textContent = 'Validating API key…';
      const res = await validateApiKey(keyVal);
      if(!res || !res.ok){ settingsStatus.textContent = 'API key validation failed: ' + (res && res.message ? res.message : 'unknown'); settingsStatus.style.color = '#dc2626'; return; }
    }

    // Validate bg image by attempting to load it (if provided)
    if(bgVal){
      settingsStatus.textContent = 'Checking background image…';
      const ok = await new Promise((resolve)=>{
        const i = new Image(); i.crossOrigin='anonymous'; i.onload = ()=>resolve(true); i.onerror = ()=>resolve(false); i.src = bgVal;
        // timeout fallback
        setTimeout(()=>resolve(false), 4000);
      });
      if(!ok){ settingsStatus.textContent = 'Background image failed to load; check URL/CORS'; settingsStatus.style.color = '#dc2626'; return; }
    }

    // All validations passed — commit atomically
    try{
      if(keyVal) localStorage.setItem(apiKeyKey, keyVal);
      else localStorage.removeItem(apiKeyKey);
      const compact = compactModeEl && compactModeEl.checked;
      if(typeof compact !== 'undefined') try{ localStorage.setItem('APP_COMPACT_MODE', compact ? '1' : '0'); }catch(e){}
      applyCompactMode(compact);
      const cfg = { speed, easing, customEasing: customE, customDuration: customD, temp: tempAnim, icon: iconAnim, bgImage: bgVal };
      saveAnimConfig(cfg);
      applyAnimConfig(cfg);
      if(settingsStatus){ settingsStatus.textContent = 'Settings saved.'; settingsStatus.style.color = '#10b981'; setTimeout(()=>{ settingsStatus.textContent=''; }, 2600); }
      refreshKeyStatus();
      closeSettingsModal();
    }catch(e){ console.error('Save settings failed', e); if(settingsStatus){ settingsStatus.textContent = 'Failed to save settings'; settingsStatus.style.color = '#dc2626'; } }
  });
}

// Remove background with confirmation
if(removeBgBtn){
  removeBgBtn.addEventListener('click', ()=>{
    const confirmMsg = 'Remove the current background image and clear saved background?';
    if(!confirm(confirmMsg)) return;
    try{
      localStorage.removeItem('APP_LAST_BG');
      const cfg = loadAnimConfig(); delete cfg.bgImage; saveAnimConfig(cfg);
      applyBackground('');
      if(settingsStatus){ settingsStatus.textContent = 'Background removed.'; settingsStatus.style.color = '#10b981'; setTimeout(()=>settingsStatus.textContent='', 2000); }
    }catch(e){ console.error('remove bg failed', e); if(settingsStatus){ settingsStatus.textContent = 'Failed to remove background'; settingsStatus.style.color = '#dc2626'; } }
  });
}

async function fetchWeatherByCity(city){
  console.log('Search requested for city:', city);
  const key = getApiKey();
  if(!key) return showError('No API key provided. Open settings to add a key.');

  clearError();
  try{
    const cacheKey = cacheKeyPrefix + 'weather_' + city.toLowerCase();
    const cached = readCache(cacheKey);
    let data;
    if(cached){
      data = cached;
    } else {
      // build URL, prefer local proxy endpoint if served from same origin
      const url = buildApiUrl({ q: city, units: 'metric' }, key);
      const res = await fetch(url);
      if(!res.ok){
        // try to parse body for a message
        let msg = `HTTP ${res.status}`;
        try{
          const d = await res.json();
          if(d && d.message) msg = `${d.message} (code ${d.cod || res.status})`;
        }catch(e){ /* ignore parse */ }
        return showError('API error: ' + msg + '. Check API key and quota.');
      }
      data = await res.json();
      writeCache(cacheKey, data);
    }
    renderWeather(data);
    // fetch forecast in parallel, ignore errors
    fetchForecastByCity(city).catch(()=>{});
  try{ setLastUpdated(Date.now()); }catch(e){}
  }catch(err){
    showError('Network error. ' + err.message);
  }
}

async function fetchWeatherByCoords(lat, lon){
  console.log('Search requested for coords:', lat, lon);
  const key = getApiKey();
  if(!key) return showError('No API key provided. Open settings to add a key.');

  clearError();
  try{
    const cacheKey = cacheKeyPrefix + `weather_${lat.toFixed(2)}_${lon.toFixed(2)}`;
    const cached = readCache(cacheKey);
    let data;
    if(cached){
      data = cached;
    } else {
      const url = buildApiUrl({ lat, lon, units: 'metric' }, key);
      const res = await fetch(url);
      if(!res.ok){
        let msg = `HTTP ${res.status}`;
        try{ const d = await res.json(); if(d && d.message) msg = `${d.message} (code ${d.cod || res.status})`; }catch(e){}
        return showError('API error: ' + msg + '. Check API key and quota.');
      }
      data = await res.json();
      writeCache(cacheKey, data);
    }
    renderWeather(data);
  // if we got a valid place name from coords, update the search input and persist
  try{
    if(data && data.name){
      cityInput.value = data.name;
      try{ localStorage.setItem('last_city', data.name); }catch(e){}
      // show a short located toast
      try{ showToast('Located: ' + data.name, 3000); }catch(e){}
    } else {
      // attempt a reverse-geocode fallback to get a human-readable place name
      try{
        reverseGeocode(lat, lon).then(placeName=>{
          if(placeName){
            cityInput.value = placeName;
            try{ localStorage.setItem('last_city', placeName); }catch(e){}
            try{ showToast('Located: ' + placeName, 3000); }catch(e){}
          }
        }).catch(()=>{});
      }catch(e){}
    }
  }catch(e){}
    // fetch forecast for coords
    fetchForecastByCoords(lat, lon).catch(()=>{});
  try{ setLastUpdated(Date.now()); }catch(e){}
  }catch(err){
    showError('Network error. ' + err.message);
  }
}

// Validate API key by calling a cheap weather request for a known city
async function validateApiKey(key){
  try{
    const url = `https://api.openweathermap.org/data/2.5/weather?q=London&appid=${key}&units=metric`;
    const res = await fetch(url);
    const text = await res.text();
    let data = null;
    try{ data = JSON.parse(text); }catch(e){ /* ignore */ }
    if(!res.ok){
      const msg = data && data.message ? `${data.message} (code ${data.cod || res.status})` : `HTTP ${res.status}`;
      return {ok:false, message: msg};
    }
    if(data && data.main){
      // return small summary
      return {ok:true, summary: `${data.name}: ${Math.round(data.main.temp)}°C, ${data.weather && data.weather[0] && data.weather[0].description ? data.weather[0].description : ''}`};
    }
    return {ok:false, message:'Unexpected response'};
  }catch(e){
    console.error('Validation fetch failed', e);
    return {ok:false, message: e && e.message ? e.message : String(e)};
  }
}

// Caching helpers
function writeCache(key, value){
  const payload = {ts: Date.now(), value};
  try{ localStorage.setItem(key, JSON.stringify(payload)); }catch(e){ /* ignore */ }
}
function readCache(key){
  try{
    const raw = localStorage.getItem(key);
    if(!raw) return null;
    const p = JSON.parse(raw);
    if(!p.ts || !p.value) return null;
    if(Date.now() - p.ts > cacheTTL) return null;
    return p.value;
  }catch(e){ return null; }
}

// Forecast fetching (5-day, 3-hour)
async function fetchForecastByCity(city){
  const key = getApiKey(); if(!key) return;
  const cacheKey = cacheKeyPrefix + 'forecast_' + city.toLowerCase();
  const cached = readCache(cacheKey);
  let data;
  if(cached) data = cached; else {
    const url = `https://api.openweathermap.org/data/2.5/forecast?q=${encodeURIComponent(city)}&appid=${key}&units=metric`;
    const res = await fetch(url);
    if(!res.ok) return; // ignore
    data = await res.json();
    writeCache(cacheKey, data);
  }
  renderForecast(data);
}

async function fetchForecastByCoords(lat, lon){
  const key = getApiKey(); if(!key) return;
  const cacheKey = cacheKeyPrefix + `forecast_${lat.toFixed(2)}_${lon.toFixed(2)}`;
  const cached = readCache(cacheKey);
  let data;
  if(cached) data = cached; else {
    const url = `https://api.openweathermap.org/data/2.5/forecast?lat=${lat}&lon=${lon}&appid=${key}&units=metric`;
    const res = await fetch(url);
    if(!res.ok) return;
    data = await res.json();
    writeCache(cacheKey, data);
  }
  renderForecast(data);
}

function renderForecast(data){
  if(!data || !data.list) return;
  // pick one forecast per day (midday if available)
  const byDay = {};
  data.list.forEach(item=>{
    const d = new Date(item.dt * 1000);
    const day = d.toLocaleDateString(undefined, {weekday:'short', month:'short', day:'numeric'});
    if(!byDay[day]) byDay[day] = [];
    byDay[day].push(item);
  });
  const days = Object.keys(byDay).slice(0,5);
  forecastList.innerHTML = '';
  days.forEach(day=>{
    const items = byDay[day];
    // pick item closest to 12:00
    let chosen = items.reduce((a,b)=> Math.abs(new Date(a.dt*1000).getHours()-12) < Math.abs(new Date(b.dt*1000).getHours()-12) ? a : b);
    const el = document.createElement('div'); el.className = 'forecast-item';
    const icon = chosen.weather && chosen.weather[0] && chosen.weather[0].icon ? `https://openweathermap.org/img/wn/${chosen.weather[0].icon}@2x.png` : '';
    el.innerHTML = `<div class="day">${day}</div>
      <div class="f-icon" style="height:56px;background-image:url(${icon});background-size:contain;background-repeat:no-repeat;margin:6px auto"></div>
      <div class="f-temp">${Math.round(chosen.main.temp)}°C</div>
      <div class="f-desc">${chosen.weather && chosen.weather[0] && chosen.weather[0].description ? capitalize(chosen.weather[0].description) : ''}</div>`;
    forecastList.appendChild(el);
  });
  forecastSection.classList.remove('hidden');
    // animate forecast items with a stagger
    try{
      forecastList.classList.remove('stagger-fade');
      void forecastList.offsetWidth;
      forecastList.classList.add('stagger-fade');
    }catch(e){}
}

function renderWeather(data){
  if(!data || !data.main) return showError('Invalid data from API');
  cityName.textContent = `${data.name}, ${data.sys && data.sys.country ? data.sys.country : ''}`;
  // render decorative graphic
  try{ renderWeatherGraphic(data); }catch(e){/* ignore */}
  // update page background
  try{ setWeatherBackgroundClass(data); }catch(e){}
  // temp display: either immediate or tween
  const cfg = loadAnimConfig();
  const target = Math.round(data.main.temp);
  if(cfg.temp){
    tweenNumber(tempEl, target, 600);
  } else {
    tempEl.textContent = target + '°C';
  }
  descEl.textContent = data.weather && data.weather[0] && data.weather[0].description ? capitalize(data.weather[0].description) : '';
    // humidity and wind: animate if enabled
    const h = data.main.humidity;
    const w = (data.wind && data.wind.speed) ? data.wind.speed : 0;
    tweenNumberSimple(humidityEl, h, 600);
    tweenNumberSimple(windEl, Math.round(w), 600);

  // icon
  if(data.weather && data.weather[0] && data.weather[0].icon){
    const ic = data.weather[0].icon;
    iconEl.style.backgroundImage = `url(https://openweathermap.org/img/wn/${ic}@2x.png)`;
    iconEl.classList.remove('hidden');
    // icon animation
    const cfg2 = loadAnimConfig();
    if(cfg2.icon) iconEl.classList.add('animate'); else iconEl.classList.remove('animate');
  } else {
    iconEl.classList.add('hidden');
  }

  result.classList.remove('hidden');
  // animate the result card
  try{
    result.classList.remove('fade-in');
    void result.offsetWidth; // force reflow to restart animation
    result.classList.add('fade-in');
  }catch(e){}

  // start/stop canvas effects automatically based on weather
  try{
    const w = data && data.weather && data.weather[0] && data.weather[0].main ? data.weather[0].main.toLowerCase() : '';
    const desc = data && data.weather && data.weather[0] && data.weather[0].description ? data.weather[0].description.toLowerCase() : '';
    const icon = data && data.weather && data.weather[0] && data.weather[0].icon ? data.weather[0].icon : '';
    const isNight = icon.endsWith && icon.endsWith('n');
    if(w.includes('rain') || w.includes('drizzle')){
      // try to infer intensity from precipitation volume (mm)
      let precip = 0;
      try{ if(data.rain){ precip = data.rain['1h'] || data.rain['3h'] || 0; } }catch(e){}
      // map precip (mm) roughly into intensity (0.3 - 2.5)
      let intensity = 0.8;
      if(precip > 0) intensity = Math.min(3, 0.6 + Math.log10(precip + 1) * 1.6);
      // allow saved config to modulate it; apply preview cfg and visuals
      effects._previewCfg = effects._previewCfg || {};
      effects._previewCfg.intensity = intensity;
      try{ applyRainVisuals(intensity); }catch(e){}
      setWeatherEffects('rain', isNight);
    } else if(w.includes('snow')) setWeatherEffects('snow', isNight);
    else if(desc.includes('mist') || desc.includes('haze') || desc.includes('fog')) setWeatherEffects('mist', isNight);
    else {
      // clear any preview and stop effects
      if(effects._previewCfg) effects._previewCfg = null;
      setWeatherEffects(null);
    }
  }catch(e){ /* ignore */ }
}

// Hook refresh controls
if(refreshBtn) refreshBtn.addEventListener('click', ()=>{
  // show spinner briefly
  const s = document.createElement('span'); s.className='spinner'; refreshBtn.appendChild(s);
  const last = localStorage.getItem('last_city');
  if(last) fetchWeatherByCity(last).finally(()=> setTimeout(()=>s.remove(), 400)); else setTimeout(()=>s.remove(), 400);
});
if(autoRefreshEl) autoRefreshEl.addEventListener('change', ()=>{
  try{ localStorage.setItem('APP_AUTO_REFRESH', autoRefreshEl.checked ? '1' : '0'); }catch(e){}
  if(autoRefreshEl.checked) startAutoRefresh(); else stopAutoRefresh();
});
if(refreshIntervalEl) refreshIntervalEl.addEventListener('change', ()=>{ try{ localStorage.setItem('APP_REFRESH_INTERVAL', String(refreshIntervalEl.value)); }catch(e){} if(autoRefreshEl && autoRefreshEl.checked) startAutoRefresh(); });

// Load saved preferences on start
document.addEventListener('DOMContentLoaded', ()=>{
  try{
    const on = localStorage.getItem('APP_AUTO_REFRESH') === '1';
    const iv = localStorage.getItem('APP_REFRESH_INTERVAL');
    if(iv && refreshIntervalEl) refreshIntervalEl.value = iv;
    if(autoRefreshEl) autoRefreshEl.checked = on;
    if(on) startAutoRefresh();
  }catch(e){}
});

// Pause auto-refresh when tab hidden, resume when visible (if previously on)
let _wasAutoOn = false;
document.addEventListener('visibilitychange', ()=>{
  if(document.hidden){ _wasAutoOn = autoRefreshEl && autoRefreshEl.checked; stopAutoRefresh(); }
  else { if(_wasAutoOn){ startAutoRefresh(); _wasAutoOn = false; } }
});

// Idle detection: after 5 minutes of no user activity, pause auto-refresh; resume on activity
let _idleTimer = null;
const IDLE_TIMEOUT = 1000 * 60 * 5; // 5 minutes
function resetIdleTimer(){
  if(_idleTimer) clearTimeout(_idleTimer);
  // if we were paused for idle, resume
  const paused = document.body.dataset.idle === '1';
  if(paused){ document.body.dataset.idle = '0'; if(autoRefreshEl && autoRefreshEl.checked) startAutoRefresh(); setLastUpdated(Date.now()); }
  _idleTimer = setTimeout(()=>{
    // go idle
    document.body.dataset.idle = '1';
    if(autoRefreshEl && autoRefreshEl.checked) stopAutoRefresh();
    const el = qs('#lastUpdated'); if(el) el.textContent = 'Auto-refresh paused (idle)';
  }, IDLE_TIMEOUT);
}

['mousemove','keydown','touchstart','scroll'].forEach(ev => window.addEventListener(ev, resetIdleTimer, {passive:true}));
// start timer
resetIdleTimer();

// Render decorative graphic based on weather main/description
function renderWeatherGraphic(data){
  const el = qs('#graphic');
  if(!el) return;
  el.className = 'weather-graphic';
  // remove any previous variant classes
  el.classList.remove('weather-sunny','weather-cloudy','weather-rain','weather-snow','weather-storm','weather-mist');
  el.classList.remove('night');
  // entrance animation
  el.classList.remove('enter');
  const w = data && data.weather && data.weather[0] && data.weather[0].main ? data.weather[0].main.toLowerCase() : '';
  const desc = data && data.weather && data.weather[0] && data.weather[0].description ? data.weather[0].description.toLowerCase() : '';
  if(w.includes('clear')) el.classList.add('weather-sunny');
  else if(w.includes('cloud')) el.classList.add('weather-cloudy');
  else if(w.includes('rain') || w.includes('drizzle')) el.classList.add('weather-rain');
  else if(w.includes('snow')) el.classList.add('weather-snow');
  else if(w.includes('thunder')) el.classList.add('weather-storm');
  else if(desc.includes('mist') || desc.includes('haze') || desc.includes('fog')) el.classList.add('weather-mist');
  else el.classList.add('weather-cloudy');

  // determine day vs night: prefer icon suffix (e.g. '01n'), fallback to sunrise/sunset
  let isNight = false;
  try{
    const icon = data && data.weather && data.weather[0] && data.weather[0].icon ? data.weather[0].icon : '';
    if(icon && icon.length >=3){ isNight = icon.endsWith('n'); }
    else if(data && data.sys && data.sys.sunrise && data.sys.sunset){
      const now = Date.now()/1000;
      isNight = now < data.sys.sunrise || now > data.sys.sunset;
    }
  }catch(e){ }
  if(isNight) el.classList.add('night');

  // trigger entrance animation
  requestAnimationFrame(()=>{ el.classList.add('enter'); });
}

// tween number helper (simple)
function tweenNumber(el, target, duration=600){
  const start = parseInt(el.textContent,10) || 0;
  const startMs = performance.now();
  const raf = (now)=>{
    const t = Math.min(1, (now - startMs)/duration);
    const v = Math.round(start + (target - start) * easeOutCubic(t));
    el.textContent = v + '°C';
    if(t < 1) requestAnimationFrame(raf);
  };
  requestAnimationFrame(raf);
}
function easeOutCubic(t){ return 1 - Math.pow(1-t,3); }

function tweenNumberSimple(el, target, duration=600){
  const start = parseInt(el.textContent,10) || 0;
  const startMs = performance.now();
  const raf = (now)=>{
    const t = Math.min(1, (now - startMs)/duration);
    const v = Math.round(start + (target - start) * easeOutCubic(t));
    el.textContent = v;
    if(t < 1) requestAnimationFrame(raf);
  };
  requestAnimationFrame(raf);
}

function capitalize(s){
  return s.replace(/(^|\s)\S/g, t=>t.toUpperCase());
}

form.addEventListener('submit', e=>{
  e.preventDefault();
  const city = cityInput.value && cityInput.value.trim();
  if(!city) return showError('Please enter a city name.');
  fetchWeatherByCity(city);
});

geoBtn.addEventListener('click', ()=>{
  clearError();
  if(!navigator.geolocation) return showError('Geolocation not supported in this browser.');
  navigator.geolocation.getCurrentPosition(pos=>{
    fetchWeatherByCoords(pos.coords.latitude, pos.coords.longitude);
  }, err=>{
    showError('Geo error: ' + err.message);
  });
});

// On load, try to load a last-searched city from localStorage
(function init(){
  const last = localStorage.getItem('last_city');
  if(last){
    cityInput.value = last;
    // don't auto-search to avoid surprise network calls
  }
}());

// Save last city after successful search
// We'll wrap fetchWeatherByCity to save last city
const origFetchWeatherByCity = fetchWeatherByCity;
fetchWeatherByCity = async function(city){
  await origFetchWeatherByCity(city);
  if(city) localStorage.setItem('last_city', city);
};
