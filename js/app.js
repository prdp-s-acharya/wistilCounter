/**
 * WistilCounter — Intelligent Acoustic Whistle Counter
 * Real-time Web Audio DSP Analysis for Pressure Cookers
 * 
 * Logic Highlights:
 * 1. Web Audio Analyser FFT extracts frequency data.
 * 2. Whistle energy is isolated in the high frequency band (2kHz - 6kHz).
 * 3. Compares Whistle-band energy vs Low-frequency ambient band energy (Pitch Ratio check).
 * 4. Checks volume threshold (in decibels) and sustained duration.
 * 5. Debounces subsequent detections via an active lockout cooldown window.
 * 6. Visualizes waveforms/spectra and triggers silent visual overlays.
 */

document.addEventListener('DOMContentLoaded', () => {
  // --- UI Elements ---
  const startMicBtn = document.getElementById('startMicBtn');
  const pauseMicBtn = document.getElementById('pauseMicBtn');
  const resetSessionBtn = document.getElementById('resetSessionBtn');
  const connectionStatus = document.getElementById('connectionStatus');
  const statusText = connectionStatus.querySelector('.status-text');
  
  const whistleCountDisplay = document.getElementById('whistleCount');
  const targetIndicator = document.getElementById('targetIndicator');
  const sessionTimerDisplay = document.getElementById('sessionTimer');
  
  const progressRingBar = document.getElementById('progressRingBar');
  
  const detectionStatePill = document.getElementById('detectionState');
  const detectionStateText = document.getElementById('detectionStateText');
  const pulseIndicator = detectionStatePill.querySelector('.pulse-indicator');
  
  const viewWaveformBtn = document.getElementById('viewWaveformBtn');
  const viewSpectrumBtn = document.getElementById('viewSpectrumBtn');
  const visualizerCanvas = document.getElementById('visualizerCanvas');
  const thresholdLineOverlay = document.getElementById('thresholdLineOverlay');
  const thresholdDbDisplay = document.getElementById('thresholdDbDisplay');
  const whistleBandMarker = document.getElementById('whistleBandMarker');
  
  const dbValueText = document.getElementById('dbValueText');
  const dbMeterFill = document.getElementById('dbMeterFill');
  
  // Settings Inputs
  const targetSlider = document.getElementById('targetSlider');
  const targetDisplayValue = document.getElementById('targetDisplayValue');
  const incTargetBtn = document.getElementById('incTargetBtn');
  const decTargetBtn = document.getElementById('decTargetBtn');
  
  const sensitivitySlider = document.getElementById('sensitivitySlider');
  const sensitivityDisplayValue = document.getElementById('sensitivityDisplayValue');
  
  const pitchSlider = document.getElementById('pitchSlider');
  const pitchDisplayValue = document.getElementById('pitchDisplayValue');
  
  const durationSlider = document.getElementById('durationSlider');
  const durationDisplayValue = document.getElementById('durationDisplayValue');
  
  const manualIncBtn = document.getElementById('manualIncBtn');
  const manualDecBtn = document.getElementById('manualDecBtn');
  
  // Logs & History
  const clearLogsBtn = document.getElementById('clearLogsBtn');
  const sessionLogsList = document.getElementById('sessionLogsList');
  const logsEmptyState = document.getElementById('logsEmptyState');
  
  const pastSessionsList = document.getElementById('pastSessionsList');
  const historyEmptyState = document.getElementById('historyEmptyState');
  
  // Alert Overlay
  const alertOverlay = document.getElementById('alertOverlay');
  const alertTargetCount = document.getElementById('alertTargetCount');
  const dismissAlertBtn = document.getElementById('dismissAlertBtn');
  
  // --- State Variables ---
  let audioContext = null;
  let audioStream = null;
  let analyserNode = null;
  let sourceNode = null;
  let animationFrameId = null;
  
  let isListening = false;
  let currentCount = 0;
  let targetCount = parseInt(targetSlider.value, 10);
  
  // Audio Settings Variables (linked to UI sliders)
  let sensitivityDb = parseInt(sensitivitySlider.value, 10); // dB threshold (e.g. -40)
  let pitchStrictness = parseInt(pitchSlider.value, 10) / 100; // ratio threshold (e.g. 0.85)
  let minDurationSec = parseInt(durationSlider.value, 10) / 10; // e.g. 1.2s
  
  // Detection State Machine
  let whistleActive = false;
  let whistleStartTime = 0;
  let cooldownEndTime = 0;
  const COOLDOWN_LOCKOUT_MS = 6000; // 6 seconds debounce lockout
  
  // Timers & History
  let sessionStartTime = 0;
  let sessionTimerInterval = null;
  let sessionLogs = [];
  let pastSessions = [];
  
  let visualizerMode = 'wave'; // 'wave' or 'spectrum'
  
  // SVG steam animations
  const cookerLogoGroup = document.querySelector('.logo-icon');
  
  // Initialize ring gauge stroke properties
  const RING_RADIUS = 110;
  const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
  progressRingBar.style.strokeDasharray = `${RING_CIRCUMFERENCE} ${RING_CIRCUMFERENCE}`;
  updateProgressRing();

  // Load persistent history
  loadHistoryFromStorage();
  
  // --- Event Listeners ---
  
  // Toggle monitoring
  startMicBtn.addEventListener('click', startMonitoring);
  pauseMicBtn.addEventListener('click', pauseMonitoring);
  resetSessionBtn.addEventListener('click', resetSession);
  
  // Target Count Adjustments
  targetSlider.addEventListener('input', (e) => {
    updateTarget(parseInt(e.target.value, 10));
  });
  incTargetBtn.addEventListener('click', () => {
    if (targetSlider.value < 15) {
      updateTarget(parseInt(targetSlider.value, 10) + 1);
    }
  });
  decTargetBtn.addEventListener('click', () => {
    if (targetSlider.value > 1) {
      updateTarget(parseInt(targetSlider.value, 10) - 1);
    }
  });
  
  // Settings Sliders
  sensitivitySlider.addEventListener('input', (e) => {
    sensitivityDb = parseInt(e.target.value, 10);
    sensitivityDisplayValue.textContent = `${sensitivityDb} dB`;
    updateThresholdLineOverlay();
  });
  
  pitchSlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    pitchStrictness = val / 100;
    
    let label = "Wide";
    if (val >= 85) label = "Strict";
    else if (val >= 70) label = "Medium";
    
    pitchDisplayValue.textContent = `${label} (${val}%)`;
  });
  
  durationSlider.addEventListener('input', (e) => {
    const val = parseInt(e.target.value, 10);
    minDurationSec = val / 10;
    durationDisplayValue.textContent = `${minDurationSec.toFixed(1)}s`;
  });
  
  // Manual Correction Overrides
  manualIncBtn.addEventListener('click', () => {
    adjustWhistleCount(1, true);
  });
  manualDecBtn.addEventListener('click', () => {
    adjustWhistleCount(-1, true);
  });
  
  // Visualizer Toggle Tabs
  viewWaveformBtn.addEventListener('click', () => {
    visualizerMode = 'wave';
    viewWaveformBtn.classList.add('active');
    viewSpectrumBtn.classList.remove('active');
    whistleBandMarker.classList.add('hidden');
  });
  
  viewSpectrumBtn.addEventListener('click', () => {
    visualizerMode = 'spectrum';
    viewWaveformBtn.classList.remove('active');
    viewSpectrumBtn.classList.add('active');
    whistleBandMarker.classList.remove('hidden');
  });
  
  // Logs Cards Actions
  clearLogsBtn.addEventListener('click', clearSessionLogs);
  
  // Alert dismissals
  dismissAlertBtn.addEventListener('click', closeAlertOverlay);
  
  // Initialize canvas bounds on resize
  window.addEventListener('resize', resizeCanvas);
  resizeCanvas();
  updateThresholdLineOverlay();

  // --- Monitoring Core Logic ---
  
  async function startMonitoring() {
    try {
      // Initialize Web Audio Context (required to be on user click)
      if (!audioContext) {
        audioContext = new (window.AudioContext || window.webkitAudioContext)();
      }
      
      // Resume if suspended (browser auto-suspend policy)
      if (audioContext.state === 'suspended') {
        await audioContext.resume();
      }
      
      // Request user microphone access
      audioStream = await navigator.mediaDevices.getUserMedia({ 
        audio: {
          echoCancellation: false,
          noiseSuppression: false, // Turn off filters so we get raw whistle acoustics
          autoGainControl: false
        } 
      });
      
      // Setup audio graph
      sourceNode = audioContext.createMediaStreamSource(audioStream);
      analyserNode = audioContext.createAnalyser();
      analyserNode.fftSize = 2048; // Standard bin width: ~21Hz at 44.1kHz
      analyserNode.smoothingTimeConstant = 0.4; // Responsive smoothing
      
      sourceNode.connect(analyserNode);
      
      // Set State
      isListening = true;
      toggleUIListeningState(true);
      
      // Reset or start session timer
      if (sessionStartTime === 0) {
        sessionStartTime = Date.now();
        startTimer();
      }
      
      resetSessionBtn.disabled = false;
      
      // Reset whistle algorithm state
      whistleActive = false;
      
      logEvent('System', 'Microphone active. Monitoring started.');
      
      // Launch analysis & visualization loop
      processAudio();
      
    } catch (err) {
      console.error('Microphone access denied or error: ', err);
      alert('Microphone access is required to analyze cooker whistles. Please check your browser permissions.');
      stopAudioGraph();
    }
  }
  
  function pauseMonitoring() {
    isListening = false;
    toggleUIListeningState(false);
    stopAudioGraph();
    pauseTimer();
    
    updateDetectionPill('Paused', 'state-idle');
    logEvent('System', 'Monitoring paused.');
  }
  
  function stopAudioGraph() {
    if (animationFrameId) {
      cancelAnimationFrame(animationFrameId);
      animationFrameId = null;
    }
    if (audioStream) {
      audioStream.getTracks().forEach(track => track.stop());
      audioStream = null;
    }
    if (sourceNode) {
      sourceNode.disconnect();
      sourceNode = null;
    }
  }
  
  function resetSession() {
    const confirmReset = currentCount > 0;
    
    // Save current session to history if there is progress
    if (confirmReset) {
      saveSessionToHistory();
    }
    
    // Reset core states
    isListening = false;
    currentCount = 0;
    whistleActive = false;
    sessionStartTime = 0;
    
    stopAudioGraph();
    pauseTimer();
    
    sessionTimerDisplay.textContent = "00:00:00";
    whistleCountDisplay.textContent = "0";
    
    updateProgressRing();
    toggleUIListeningState(false);
    updateDetectionPill('Waiting to start...', 'state-idle');
    
    resetSessionBtn.disabled = true;
    
    clearSessionLogs();
    closeAlertOverlay();
    
    logEvent('System', 'Session reset.');
  }

  // --- Audio Digital Signal Processing Loop ---
  
  function processAudio() {
    if (!isListening || !analyserNode) return;
    
    const bufferLength = analyserNode.frequencyBinCount;
    const frequencyData = new Uint8Array(bufferLength);
    const timeData = new Uint8Array(bufferLength);
    
    analyserNode.getByteFrequencyData(frequencyData);
    analyserNode.getByteTimeDomainData(timeData);
    
    const sampleRate = audioContext.sampleRate;
    const binWidth = sampleRate / analyserNode.fftSize;
    
    // 1. Isolate Frequency Ranges
    // Whistles concentrate strongly between 2000 Hz and 6000 Hz.
    const whistleMinBin = Math.floor(2000 / binWidth);
    const whistleMaxBin = Math.floor(6000 / binWidth);
    
    // Ambient / Low frequency background ranges from 150 Hz to 1000 Hz.
    const lowMinBin = Math.floor(150 / binWidth);
    const lowMaxBin = Math.floor(1000 / binWidth);
    
    // 2. Calculate average energy levels
    let whistleBandSum = 0;
    for (let i = whistleMinBin; i <= whistleMaxBin; i++) {
      whistleBandSum += frequencyData[i];
    }
    const whistleEnergy = whistleBandSum / (whistleMaxBin - whistleMinBin + 1);
    
    let lowBandSum = 0;
    for (let i = lowMinBin; i <= lowMaxBin; i++) {
      lowBandSum += frequencyData[i];
    }
    const lowEnergy = lowBandSum / (lowMaxBin - lowMinBin + 1);
    
    // 3. Compute volume in Decibels (dB)
    // Normalized RMS of time domain data
    let rmsSum = 0;
    for (let i = 0; i < bufferLength; i++) {
      const normalized = (timeData[i] - 128) / 128;
      rmsSum += normalized * normalized;
    }
    const rms = Math.sqrt(rmsSum / bufferLength);
    
    // Convert to relative Decibels
    let db = -100;
    if (rms > 0) {
      db = Math.round(20 * Math.log10(rms));
    }
    
    // Smooth decibel reads slightly for UI display
    updateDbMeter(db);
    
    // 4. Compute Pitch Match Ratio
    // Whistle spectral concentration compared to ambient baseline low pitch energy
    // Cooker steam is high pitched, creating high energy ratio in high bands.
    let pitchRatio = 0;
    if (lowEnergy > 0) {
      pitchRatio = whistleEnergy / (lowEnergy + 1); // Avoid division by very low numbers
    } else {
      pitchRatio = whistleEnergy / 1;
    }
    
    // Normalize pitch ratio to an estimated percentage range [0 - 100%]
    // Whistle sounds easily trigger pitch ratios of 2.0 to 6.0+
    const pitchMatchPercentage = Math.min(100, Math.round((pitchRatio / 4) * 100));
    
    // 5. Algorithmic Whistle Evaluation State Machine
    const now = Date.now();
    const isCooldownActive = now < cooldownEndTime;
    
    // Condition A: Decibel volume crosses user sensitivity slider
    const volumeCrossesThreshold = db >= sensitivityDb;
    
    // Condition B: High-frequency pitch matches strictness parameter
    // pitchStrictness acts as ratio cutoff (e.g. 0.85 maps to high threshold ratio)
    // High strictness requires whistled pitch percentages to exceed ~75%
    const pitchMatchRequirement = (pitchMatchPercentage / 100) >= (pitchStrictness * 0.8);
    
    const criteriaMet = volumeCrossesThreshold && pitchMatchRequirement;
    
    if (isCooldownActive) {
      // Cooldown lockout period - ignore audio detection
      const remainingCooldown = Math.ceil((cooldownEndTime - now) / 1000);
      updateDetectionPill(`Lockout (${remainingCooldown}s)`, 'state-idle');
    } else if (criteriaMet) {
      if (!whistleActive) {
        // Just started detecting a potential whistle
        whistleActive = true;
        whistleStartTime = now;
        updateDetectionPill('Evaluating...', 'state-detecting');
        cookerLogoGroup.classList.add('detecting-active');
      } else {
        // Sustaining active detection
        const elapsedSustained = (now - whistleStartTime) / 1000;
        updateDetectionPill(`Detecting (${elapsedSustained.toFixed(1)}s)`, 'state-detecting');
        
        // Dynamic steam graphic visual cue
        cookerLogoGroup.classList.add('detecting-active');
      }
    } else {
      if (whistleActive) {
        // Sound died down. Evaluate if it sustained long enough to count as a whistle
        const whistleDuration = (now - whistleStartTime) / 1000;
        whistleActive = false;
        cookerLogoGroup.classList.remove('detecting-active');
        
        if (whistleDuration >= minDurationSec) {
          // Success! A valid whistle recorded
          cooldownEndTime = now + COOLDOWN_LOCKOUT_MS;
          adjustWhistleCount(1, false, whistleDuration);
        } else {
          // Noise didn't last long enough
          updateDetectionPill('Listening...', 'state-listening');
          logEvent('System', `Ignored short sound: ${whistleDuration.toFixed(1)}s (min ${minDurationSec.toFixed(1)}s)`);
        }
      } else {
        updateDetectionPill('Listening...', 'state-listening');
        cookerLogoGroup.classList.remove('detecting-active');
      }
    }
    
    // Draw current canvas visualizer frame
    drawVisualizer(timeData, frequencyData, bufferLength, db);
    
    // Queue next frame
    animationFrameId = requestAnimationFrame(processAudio);
  }

  // --- Canvas Rendering Functions ---
  
  function resizeCanvas() {
    const rect = visualizerCanvas.parentElement.getBoundingClientRect();
    visualizerCanvas.width = rect.width;
    visualizerCanvas.height = rect.height;
  }
  
  function updateThresholdLineOverlay() {
    // Map -70 dB -> 0% (bottom of canvas) and -10 dB -> 100% (top of canvas)
    const min = -70;
    const max = -10;
    const pct = ((sensitivityDb - min) / (max - min)) * 100;
    const boundedPct = Math.max(0, Math.min(100, pct));
    
    thresholdLineOverlay.style.bottom = `${boundedPct}%`;
    thresholdDbDisplay.textContent = `${sensitivityDb} dB`;
  }
  
  function drawVisualizer(timeData, frequencyData, bufferLength, currentDb) {
    const canvas = visualizerCanvas;
    const ctx = canvas.getContext('2d');
    const width = canvas.width;
    const height = canvas.height;
    
    ctx.clearRect(0, 0, width, height);
    
    // Grid Lines (Background grid)
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.02)';
    ctx.lineWidth = 1;
    const gridCols = 10;
    const gridRows = 6;
    
    for (let i = 0; i < gridCols; i++) {
      const x = (width / gridCols) * i;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
    }
    for (let i = 0; i < gridRows; i++) {
      const y = (height / gridRows) * i;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    
    if (visualizerMode === 'wave') {
      // --- Render Oscilloscope Waveform ---
      ctx.beginPath();
      ctx.lineWidth = 2.5;
      
      const grad = ctx.createLinearGradient(0, 0, width, 0);
      grad.addColorStop(0, '#3b82f6'); // Royal blue
      grad.addColorStop(0.5, '#06b6d4'); // Glowing Cyan
      grad.addColorStop(1, '#10b981'); // Green
      
      ctx.strokeStyle = grad;
      
      // If we are currently detecting a whistle, draw a thicker orange wave
      if (whistleActive) {
        ctx.strokeStyle = '#f59e0b';
        ctx.lineWidth = 3.5;
      }
      
      const sliceWidth = width / bufferLength;
      let x = 0;
      
      for (let i = 0; i < bufferLength; i++) {
        // Normalized time byte [0-255]
        const v = timeData[i] / 128.0;
        const y = (v * height) / 2.0;
        
        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
        
        x += sliceWidth;
      }
      
      ctx.lineTo(width, height / 2);
      ctx.stroke();
      
    } else {
      // --- Render Spectrum Analyzer Bars ---
      const barWidth = (width / (bufferLength * 0.7)) * 1.5; // Render first 70% of frequency spectrum
      let barHeight;
      let x = 0;
      
      const grad = ctx.createLinearGradient(0, height, 0, 0);
      grad.addColorStop(0, 'rgba(6, 182, 212, 0.2)');
      grad.addColorStop(0.6, '#06b6d4');
      grad.addColorStop(1, '#f59e0b');
      
      for (let i = 0; i < bufferLength * 0.7; i++) {
        barHeight = (frequencyData[i] / 255) * height;
        
        ctx.fillStyle = whistleActive ? 'rgba(245, 158, 11, 0.8)' : grad;
        ctx.fillRect(x, height - barHeight, barWidth - 1, barHeight);
        
        x += barWidth;
      }
    }
  }
  
  function updateDbMeter(db) {
    // Map -80 dB -> 0% width, -10 dB -> 100% width
    const min = -80;
    const max = -10;
    const range = max - min;
    const normalized = Math.max(0, Math.min(100, ((db - min) / range) * 100));
    
    dbMeterFill.style.width = `${normalized}%`;
    dbValueText.textContent = db <= -80 ? '-∞ dB' : `${db} dB`;
    
    // Dynamic color shifting for volume fills
    if (db >= sensitivityDb) {
      dbMeterFill.style.background = '#f59e0b'; // Alarm Orange when crossing sensitivity
    } else {
      dbMeterFill.style.background = 'linear-gradient(90deg, var(--color-accent), var(--color-success))';
    }
  }

  // --- Whistle Actions & Overrides ---
  
  function adjustWhistleCount(amount, isManual = false, duration = 0) {
    const previous = currentCount;
    currentCount = Math.max(0, currentCount + amount);
    
    // Numerical feedback animation bump
    whistleCountDisplay.textContent = currentCount;
    whistleCountDisplay.classList.add('bump');
    setTimeout(() => {
      whistleCountDisplay.classList.remove('bump');
    }, 150);
    
    updateProgressRing();
    
    // Logs tracking
    const typeLabel = isManual ? 'Manual Override' : 'Auto DSP';
    
    if (amount > 0) {
      const details = duration > 0 ? `(steam duration ${duration.toFixed(1)}s)` : '';
      logEvent(typeLabel, `Whistle #${currentCount} recorded ${details}.`, isManual ? 'manual' : '');
      
      if (!isManual) {
        updateDetectionPill(`Whistle Detected! (+1)`, 'state-detected');
        // Quick visual flash state
        setTimeout(() => {
          updateDetectionPill('Listening...', 'state-listening');
        }, 3000);
      }
    } else if (amount < 0 && previous > 0) {
      logEvent(typeLabel, `Whistle count decremented to ${currentCount}.`, 'manual');
    }
    
    // Check target boundaries
    checkTargetThreshold();
  }
  
  function updateTarget(val) {
    targetCount = val;
    targetSlider.value = val;
    targetDisplayValue.textContent = val;
    targetIndicator.textContent = `Target: ${val}`;
    
    updateProgressRing();
    checkTargetThreshold();
  }
  
  function updateProgressRing() {
    const fraction = targetCount > 0 ? Math.min(1.0, currentCount / targetCount) : 0;
    const offset = RING_CIRCUMFERENCE - (fraction * RING_CIRCUMFERENCE);
    progressRingBar.style.strokeDashoffset = offset;
    
    // Glow accents based on target status
    if (currentCount >= targetCount && targetCount > 0) {
      progressRingBar.style.stroke = 'var(--color-success)';
      whistleCountDisplay.style.textShadow = '0 0 30px rgba(16, 185, 129, 0.4)';
    } else {
      progressRingBar.style.stroke = 'url(#barGrad)';
      whistleCountDisplay.style.textShadow = '0 0 30px rgba(6, 182, 212, 0.2)';
    }
  }
  
  function checkTargetThreshold() {
    if (currentCount >= targetCount && targetCount > 0) {
      triggerTargetReachedAlert();
    } else {
      // Ensure alert flashes are removed if target was raised or count reduced
      closeAlertOverlay();
    }
  }
  
  function triggerTargetReachedAlert() {
    // Show Fullscreen overlay modal
    alertTargetCount.textContent = currentCount;
    alertOverlay.classList.remove('hidden');
    
    // Add pulsing full body background styling (silent visual cue)
    document.body.classList.add('alert-flashing');
    
    // Double safeguard - insert highlight alert row in timelines
    logEvent('ALERT', `TARGET OF ${targetCount} WHISTLES REACHED! Turn off stove stove immediately.`, 'alert-trigger');
  }
  
  function closeAlertOverlay() {
    alertOverlay.classList.add('hidden');
    document.body.classList.remove('alert-flashing');
  }

  // --- Session Timer Functions ---
  
  function startTimer() {
    clearInterval(sessionTimerInterval);
    sessionTimerInterval = setInterval(() => {
      if (sessionStartTime > 0) {
        const elapsedMs = Date.now() - sessionStartTime;
        sessionTimerDisplay.textContent = formatTime(elapsedMs);
      }
    }, 1000);
  }
  
  function pauseTimer() {
    clearInterval(sessionTimerInterval);
    sessionTimerInterval = null;
  }
  
  function formatTime(ms) {
    const totalSecs = Math.floor(ms / 1000);
    const hrs = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    
    const pad = (n) => String(n).padStart(2, '0');
    return `${pad(hrs)}:${pad(mins)}:${pad(secs)}`;
  }

  // --- UI Interactivity Classes ---
  
  function toggleUIListeningState(listening) {
    if (listening) {
      startMicBtn.classList.add('hidden');
      pauseMicBtn.classList.remove('hidden');
      connectionStatus.className = 'status-badge status-listening';
      statusText.textContent = 'Monitoring Active';
      cookerLogoGroup.classList.add('listening-active');
    } else {
      startMicBtn.classList.remove('hidden');
      pauseMicBtn.classList.add('hidden');
      connectionStatus.className = 'status-badge status-offline';
      statusText.textContent = 'Mic Offline';
      cookerLogoGroup.classList.remove('listening-active');
    }
  }
  
  function updateDetectionPill(text, className) {
    detectionStatePill.className = `detection-state-pill ${className}`;
    detectionStateText.textContent = text;
  }

  // --- Logs & Session Persistence ---
  
  function logEvent(source, description, modifier = '') {
    const timestamp = new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const logId = Date.now() + Math.random().toString(36).substr(2, 5);
    
    const event = { id: logId, time: timestamp, source, desc: description, type: modifier };
    sessionLogs.unshift(event);
    
    renderLogsList();
  }
  
  function renderLogsList() {
    if (sessionLogs.length === 0) {
      logsEmptyState.classList.remove('hidden');
      sessionLogsList.innerHTML = '';
      return;
    }
    
    logsEmptyState.classList.add('hidden');
    sessionLogsList.innerHTML = sessionLogs.map(log => {
      let cssClass = 'log-item';
      if (log.type === 'manual') cssClass += ' manual';
      if (log.type === 'alert-trigger') cssClass += ' alert-trigger';
      
      return `
        <li class="${cssClass}">
          <div>
            <span class="log-desc">${log.desc}</span>
          </div>
          <span class="log-time">${log.time}</span>
        </li>
      `;
    }).join('');
  }
  
  function clearSessionLogs() {
    sessionLogs = [];
    renderLogsList();
  }
  
  function saveSessionToHistory() {
    const elapsedMs = Date.now() - sessionStartTime;
    const durationStr = formatTime(elapsedMs);
    const dateStr = new Date().toLocaleDateString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
    
    const sessionRecord = {
      id: Date.now(),
      date: dateStr,
      whistles: currentCount,
      target: targetCount,
      duration: durationStr,
      completed: currentCount >= targetCount
    };
    
    pastSessions.unshift(sessionRecord);
    // Keep max 5 history logs
    if (pastSessions.length > 5) {
      pastSessions.pop();
    }
    
    localStorage.setItem('wistil_history', JSON.stringify(pastSessions));
    renderHistoryList();
  }
  
  function loadHistoryFromStorage() {
    const stored = localStorage.getItem('wistil_history');
    if (stored) {
      try {
        pastSessions = JSON.parse(stored);
        renderHistoryList();
      } catch (err) {
        console.error("Failed loading local histories: ", err);
      }
    }
  }
  
  function renderHistoryList() {
    if (pastSessions.length === 0) {
      historyEmptyState.classList.remove('hidden');
      pastSessionsList.innerHTML = '';
      return;
    }
    
    historyEmptyState.classList.add('hidden');
    pastSessionsList.innerHTML = pastSessions.map(session => {
      const tag = session.completed ? `<span class="history-tag">Completed</span>` : `<span class="history-tag" style="color:var(--text-secondary); background:rgba(255,255,255,0.05)">Incomplete</span>`;
      return `
        <li class="history-item">
          <div class="history-header-row">
            <span>Dish Session (${session.whistles}/${session.target} Whistles)</span>
            ${tag}
          </div>
          <div class="history-meta-row">
            <span class="history-date">${session.date}</span>
            <span>Duration: ${session.duration}</span>
          </div>
        </li>
      `;
    }).join('');
  }
});
