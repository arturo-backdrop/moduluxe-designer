import React, { useState, useCallback, useEffect, useRef } from 'react';
import GraphicEditor from './components/GraphicEditor.jsx';
import { opEnsureSet, opEnsureRowSet, opCleanup, opRemove, opAdd, faceKey, clearSavedImages } from './three/graphics/index.js';
import * as gfxApi from './three/graphics/index.js';
import { CONFIG } from './config.js';
import { useAutoSave, loadSavedProject, clearSavedProject, getActiveId, setActiveId, startNewSession, getRecents, allSavedImageIds } from './hooks/useAutoSave.js';
import ResumeDialog from './components/ResumeDialog.jsx';
import { loadModel } from './three/glbParser.js';
import { toDisplay, fromDisplay } from './units.js';
import { normalizeManifest } from './manifest.js';
import MobileNotice, { useIsSmallScreen } from './components/MobileNotice.jsx';
import { measureModelBox } from './three/measureModel.js';
import { itemRect, findFreeOffset } from './placement.js';

import Onboarding  from './components/Onboarding.jsx';
import Tour, { useTour } from './components/Tour.jsx';
import Viewport    from './components/Viewport.jsx';
import RadialMenu  from './components/RadialMenu.jsx';
import Sidebar     from './components/Sidebar.jsx';
import Header      from './components/Header.jsx';
import Toolbar     from './components/Toolbar.jsx';
import BottomBar   from './components/BottomBar.jsx';
import QuotePanel     from './components/QuotePanel.jsx';
import AIRenderModal   from './components/AIRenderModal.jsx';
import AIRenderLoading from './components/AIRenderLoading.jsx';
import VideoWidget from './components/VideoWidget.jsx';

const styles = {
  root: { position:'relative', width:'100%', height:'100%', overflow:'hidden' },
  ui:   { position:'absolute', inset:0, pointerEvents:'none', zIndex:10 },
};

const DEFAULT_STATE = {
  projectName: 'My Booth Design',
  floorSize:   null,
  activePreset:null,
  sceneItems:  [],
  mode:        'place',
  activeTool:  'select',
};

function AppMain() {
  const [catalogReady,   setCatalogReady]   = useState(false);
  const [glbsReady,      setGlbsReady]      = useState(false);
  const [loadProgress,   setLoadProgress]   = useState({ loaded: 0, total: 0 });
  const [onboardingDone, setOnboardingDone] = useState(false);
  const [catalog,        setCatalog]        = useState({});
  const [presets,        setPresets]        = useState([]); // preset items from manifest
  const [projectName,    setProjectName]    = useState(DEFAULT_STATE.projectName);
  const [floorSize,      setFloorSize]      = useState(DEFAULT_STATE.floorSize);
  const [activePreset,   setActivePreset]   = useState(DEFAULT_STATE.activePreset);
  const [sceneItems,     setSceneItems]     = useState(DEFAULT_STATE.sceneItems);
  const [mode,           setMode]           = useState(DEFAULT_STATE.mode);
  const [activeTool,     setActiveTool]     = useState(DEFAULT_STATE.activeTool);
  const [units,          setUnits]          = useState('ft');
  const [radialMenu,     setRadialMenu]     = useState(null);
  const [gfxEdit,        setGfxEdit]        = useState(null);   // { key: 'uid|front' } while editing a panel graphic
  const [gfxMsg,         setGfxMsg]         = useState(null);
  const { active: tourActive, start: startTour, done: doneTour } = useTour();
  const tourAdvanceRef = useRef(null);
  const tourActionRef  = useRef(null);

  const handleTourAction = useCallback((action, advance) => {
    tourActionRef.current  = action;
    tourAdvanceRef.current = advance;
  }, []);

  // Auto-advance tour when user does the right action
  const checkTourAction = useCallback((action) => {
    if (!tourActive) return;
    if (tourActionRef.current === action && tourAdvanceRef.current) {
      tourAdvanceRef.current();
    }
  }, [tourActive]);
  const radialMenuWrapperRef = useRef(null);
  const viewportEngRef       = useRef(null);
  // handle for the headless regression tests (tests/), only when the page is opened with ?test
  useEffect(() => { if (new URLSearchParams(location.search).has('test')) window.__moduluxe = { eng: () => viewportEngRef.current, gfx: gfxApi, setItems: setSceneItems, openGraphic: (uid) => openGraphic(uid) }; }, []);
  const [captureMode,    setCaptureMode]    = useState(false);
  const [overlapPrompt,  setOverlapPrompt]  = useState(null); // preset waiting for "place it on top?" answer
  const [hoverTooltip,  setHoverTooltip]   = useState(null); // {x,y} | null
  const [aiCapture,     setAiCapture]      = useState(null);  // base64 PNG
  const [aiModalOpen,   setAiModalOpen]    = useState(false);
  const [aiLoading,     setAiLoading]      = useState(false);
  const [aiResult,      setAiResult]       = useState(null);
  const [aiModalExiting, setAiModalExiting] = useState(false);
  const [history,        setHistory]        = useState([[]])
  const [historyIdx,     setHistoryIdx]     = useState(0);
  const historyRef    = useRef([[]]);
  const historyIdxRef = useRef(0);
  const pushTimerRef  = useRef(null);
  // refs updated synchronously in pushHistory/undo/redo

  // Hover tooltip for right-click hint
  useEffect(() => {
    let timer = null;
    const onHover = e => {
      clearTimeout(timer);
      timer = setTimeout(() => setHoverTooltip({ x: e.detail.x, y: e.detail.y }), 1000);
    };
    const onMove = e => {
      setHoverTooltip(prev => prev ? { x: e.detail.x, y: e.detail.y } : null);
    };
    const onOut = () => { clearTimeout(timer); setHoverTooltip(null); };
    const onClick = () => { clearTimeout(timer); setHoverTooltip(null); };
    window.addEventListener('viewport:hover', onHover);
    window.addEventListener('viewport:hovermove', onMove);
    window.addEventListener('viewport:hoverout', onOut);
    window.addEventListener('viewport:click', onClick);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('viewport:hover', onHover);
      window.removeEventListener('viewport:hovermove', onMove);
      window.removeEventListener('viewport:hoverout', onOut);
      window.removeEventListener('viewport:click', onClick);
    };
  }, []);

  // Load catalog + prefetch all GLBs
  useEffect(() => {
    if (!CONFIG.manifestUrl) { setCatalogReady(true); return; }

    fetch(CONFIG.manifestUrl)
      .then(r => r.json())
      .then(async data => {
        const items = normalizeManifest(data);
        const map = {};
        const accMap = {};
        const manifestPresets = [];
        items.forEach(item => {
          if (item.type === 'preset') {
            manifestPresets.push(item);
            return;
          }
          map[item.id] = item;
          (item.sockets || []).forEach(s => {
            if (s.accessoryFile && !accMap[s.accessoryFile]) {
              accMap[s.accessoryFile] = { price: s.price || 0, name: s.label || s.name };
            }
          });
        });
        map.__accessories = accMap;
        setCatalog(map);

        // Fetch external preset files if they have a `file` URL
        const resolvedPresets = await Promise.all(manifestPresets.map(async preset => {
          if (!preset.file) return preset;
          try {
            const r = await fetch(preset.file);
            const pData = await r.json();
            if (pData.items) {
              return { ...preset, items: pData.items.map(it => ({
                modelId: it.modelId || it.catalogId,
                x: it.x || 0, z: it.z || 0, rotY: it.rotY || 0, color: it.color || null,
                socketStates: it.socketStates || {},
                toggleStates: it.toggleStates || {},
              }))};
            }
            if (Array.isArray(pData)) return { ...preset, items: pData };
            return preset;
          } catch(e) {
            console.warn('Failed to load preset file:', preset.file, e);
            return preset;
          }
        }));
        setPresets(resolvedPresets);

        // UI ready immediately — GLBs load in background
        setCatalogReady(true);

        // Collect accessory GLBs from sockets
        const accFiles = new Set();
        items.forEach(item => {
          (item.sockets || []).forEach(s => {
            if (s.accessoryFile) accFiles.add(s.accessoryFile);
          });
        });
        const accItems = [...accFiles].map(f => ({ file: f, load_priority: 0 }));

        const withFile = [
          ...items.filter(i => i.file && i.type !== 'preset').sort((a, b) => (b.load_priority || 0) - (a.load_priority || 0)),
          ...accItems,
        ];

        let loaded = 0;
        setLoadProgress({ loaded: 0, total: withFile.length });

        const CONCURRENCY = 4;
        let idx = 0;
        function next() {
          if (idx >= withFile.length) return;
          const item = withFile[idx++];
          loadModel(item.file)
            .catch(() => {})
            .finally(() => {
              loaded++;
              setLoadProgress({ loaded, total: withFile.length });
              if (loaded === withFile.length) setGlbsReady(true);
              next();
            });
        }
        for (let i = 0; i < CONCURRENCY; i++) next();
      })
      .catch(e => { console.warn('Catalog load failed:', e); setCatalogReady(true); });
  }, []);

  // Sessions: a refresh keeps this tab's design silently; a NEW tab offers the recent designs.
  const [resumeList, setResumeList] = useState(null);
  const [sessionTick, setSessionTick] = useState(0);
  const applySaved = useCallback((saved) => {
    if (!saved) return;
    setProjectName(saved.projectName || DEFAULT_STATE.projectName);
    setFloorSize(saved.floorSize     || null);
    setActivePreset(saved.activePreset || null);
    setSceneItems(saved.sceneItems   || []);
    if (saved.floorSize) setOnboardingDone(true);
  }, []);
  useEffect(() => {
    if (getActiveId()) { applySaved(loadSavedProject()); return; }   // refresh (or first visit in this tab)
    const recents = getRecents();
    if (recents.length) setResumeList(recents); else startNewSession();
  }, [applySaved]);
  const resumeContinue = useCallback((id) => {
    setActiveId(id); applySaved(loadSavedProject()); setResumeList(null); setSessionTick(t => t + 1);
  }, [applySaved]);
  const resumeNew = useCallback(() => { startNewSession(); setResumeList(null); setSessionTick(t => t + 1); }, []);

  // Once catalog is ready, restore socket/toggle states from saved project
  const restoredRef = useRef(false);
  const restoreItemStatesRef = useRef(null);
  useEffect(() => {
    if (!catalogReady || !glbsReady || restoredRef.current || !getActiveId()) return;
    restoredRef.current = true;
    const saved = loadSavedProject();
    if (saved?.sceneItems?.length) {
      setTimeout(() => restoreItemStatesRef.current?.(saved.sceneItems), 100);
    }
  }, [catalogReady, glbsReady, sessionTick]);

  useAutoSave({ projectName, floorSize, activePreset, sceneItems });

  const canUndo = historyIdx > 0;
  const canRedo = historyIdx < history.length - 1;

  const pushHistory = useCallback((items) => {
    const idx = historyIdxRef.current;
    setHistory(prev => {
      const next = [...prev.slice(0, idx + 1), items].slice(-50);
      historyRef.current = next;
      return next;
    });
    setHistoryIdx(prev => {
      const next = Math.min(prev + 1, 49);
      historyIdxRef.current = next;
      return next;
    });
  }, []);

  // Helper: set scene items and push to history
  const setAndPush = useCallback((updater) => {
    setSceneItems(prev => {
      const next = typeof updater === 'function' ? updater(prev) : updater;
      pushHistory(next);
      return next;
    });
  }, [pushHistory]);

  // ── Panel graphics ────────────────────────────────────────
  const gfxToast = useCallback((text) => { setGfxMsg({ text, id: Date.now() }); }, []);
  const openGraphic = useCallback((uid) => {
    const eng = viewportEngRef.current;
    if (!eng?.gfx?.isPanel(uid)) return;
    const key = faceKey(uid, eng.gfx.faceFacingCamera(uid));
    setRadialMenu(null);
    setSceneItems(prev => opEnsureRowSet(eng.gfx.graph(), prev, key));
    setGfxEdit({ key });
    setTimeout(() => eng.gfx.focus(key), 150);
  }, []);
  const closeGraphic = useCallback(() => {
    setSceneItems(prev => opCleanup(prev));
    setGfxEdit(null);
  }, []);
  const gfxSelectKey = useCallback((key, { focus = false } = {}) => {
    const eng = viewportEngRef.current;
    setSceneItems(prev => opEnsureRowSet(eng.gfx.graph(), prev, key));
    setGfxEdit({ key });
    if (focus) setTimeout(() => eng.gfx.focus(key), 120);
  }, []);
  useEffect(() => { if (gfxEdit) { setRadialMenu(null); setHoverTooltip(null); } }, [!!gfxEdit]);   // graphic mode owns the viewport: no radial menu or hint
  const gfxEditRefApp = useRef(null);
  gfxEditRefApp.current = gfxEdit;
  const gfxBadge = useCallback((key) => {
    const eng = viewportEngRef.current, graph = eng.gfx.graph(), cur = gfxEditRefApp.current;
    const set = cur && graph.setOfKey.get(cur.key);
    if (!set) return;
    if (set.keys.includes(key)) {                                    // a numbered panel: take it out of this graphic (the last one cannot leave)
      if (set.keys.length === 1) return;
      setAndPush(prev => opRemove(graph, prev, key));
      if (key === cur.key) setGfxEdit({ key: set.keys.find((k) => k !== key) });   // the panel being edited left: carry on with a neighbour
      gfxToast('Panel removed from this graphic.');
    } else {
      setAndPush(prev => opAdd(graph, prev, set, key));
      gfxToast('Added to this graphic.');
    }
  }, [setAndPush, gfxToast]);

  const undo = useCallback(() => {
    const idx = historyIdxRef.current;
    const hist = historyRef.current;
    if (idx <= 0 || !hist[idx - 1]) return;
    const newIdx = idx - 1;
    const snapshot = hist[newIdx];
    historyIdxRef.current = newIdx;
    setHistoryIdx(newIdx);
    setSceneItems(snapshot);
    setRadialMenu(null);
    viewportEngRef.current?.restoreSnapshot?.(snapshot);
  }, []);

  const redo = useCallback(() => {
    const idx = historyIdxRef.current;
    const hist = historyRef.current;
    if (idx >= hist.length - 1 || !hist[idx + 1]) return;
    const newIdx = idx + 1;
    const snapshot = hist[newIdx];
    historyIdxRef.current = newIdx;
    setHistoryIdx(newIdx);
    setSceneItems(snapshot);
    setRadialMenu(null);
    viewportEngRef.current?.restoreSnapshot?.(snapshot);
  }, []);

  useEffect(() => {
    const handler = (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); undo(); }
      if ((e.ctrlKey || e.metaKey) && e.key === 'y') { e.preventDefault(); redo(); }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [undo, redo]);

  const handleNew = useCallback(() => {
    if (sceneItems.length > 0) {
      if (!window.confirm('Start a new design? Your current work will be cleared.')) return;
    }
    clearSavedProject();
    clearSavedImages(allSavedImageIds());
    setGfxEdit(null);
    setProjectName(DEFAULT_STATE.projectName);
    setFloorSize(null);
    setActivePreset(null);
    setSceneItems([]);
    setHistory([[]]); 
    setHistoryIdx(0);
    setMode('place');
    setActiveTool('select');
    setRadialMenu(null);
    setOnboardingDone(false);
  }, [sceneItems]);

  // Onboarding: load floor + preset items
  const handleOnboardingComplete = useCallback(({ floorSize, preset }) => {
    setFloorSize(floorSize);
    setActivePreset(preset);
    if (preset?.items?.length) {
      const items = preset.items.map((it, i) => ({
        uid: `${it.modelId}_preset_${Date.now()}_${i}`,
        modelId: it.modelId,
        x: it.x || 0,
        z: it.z || 0,
        rotY: it.rotY || 0,
        color: it.color || null,
        socketStates: it.socketStates || {},
        toggleStates: it.toggleStates || {},
      }));
      setSceneItems(items);
      pushHistory(items);
      setTimeout(() => restoreItemStatesRef.current?.(items), 300);
    }
    setOnboardingDone(true);
  }, [pushHistory]);

  // Restore socket and toggle states for a list of items
  const restoreItemStates = useCallback((itemList) => {
    itemList.forEach(item => {
      const catalogItem = catalog[item.modelId];
      if (!catalogItem) return;
      if (item.socketStates && Object.keys(item.socketStates).length > 0) {
        const socketPositions = viewportEngRef.current?.getSocketPositions?.(item.uid) || {};
        const socketNameCount = {};
        (catalogItem.sockets || []).forEach(s => {
          const baseName = s.name;
          const allPositions = socketPositions[baseName] || [];
          const totalWithName = (catalogItem.sockets||[]).filter(x=>x.name===baseName).length;
          const isDup = totalWithName > 1;
          const idx = socketNameCount[baseName] ?? 0;
          socketNameCount[baseName] = idx + 1;
          const stateKey = isDup ? baseName + '_' + idx : baseName;
          const state = item.socketStates[stateKey] || item.socketStates[baseName];
          // Check if socket has any active state (fixed=on, distribute=count>0, positions=positionIndex>=0)
          const behavior = s.behavior || 'fixed';
          const isActive = behavior === 'fixed' ? state?.on
                         : behavior === 'distribute' ? (state?.count > 0)
                         : behavior === 'positions' ? (state?.positionIndex >= 0)
                         : false;
          if (!isActive) return;
          const myPositions = isDup ? (allPositions[idx] ? [allPositions[idx]] : []) : allPositions;
          viewportEngRef.current?.applySocketToUids([item.uid], stateKey, state, { ...s, socketPositions: myPositions });
        });
      }
      if (item.toggleStates && Object.keys(item.toggleStates).length > 0) {
        viewportEngRef.current?.applyToggleStates?.(item.uid, item.toggleStates);
      }
    });
  }, [catalog]);
  restoreItemStatesRef.current = restoreItemStates;

  // Sidebar: load only preset items, keep floor size
  const sceneItemsRef = useRef(sceneItems);
  sceneItemsRef.current = sceneItems;
  const floorSizeRef = useRef(floorSize);
  floorSizeRef.current = floorSize;

  // Adds a preset's items to the scene, shifted by (dx, dz) meters
  const addPresetItems = useCallback((preset, dx = 0, dz = 0) => {
    const groupId = `preset_group_${Date.now()}`;
    const newItems = preset.items.map((it, i) => ({
      uid: `${it.modelId}_preset_${Date.now()}_${i}`,
      modelId: it.modelId,
      x: (it.x || 0) + dx,
      z: (it.z || 0) + dz,
      rotY: it.rotY || 0,
      color: it.color || null,
      groupId,
      isPresetGroup: true,
      socketStates: it.socketStates || {},
      toggleStates: it.toggleStates || {},
    }));
    setSceneItems(prev => {
      const next = [...prev, ...newItems];
      pushHistory(next);
      return next;
    });
    setRadialMenu(null);

    // Apply socket and toggle states after GLBs finish loading
    setTimeout(() => restoreItemStatesRef.current?.(newItems), 300);
  }, [pushHistory, catalog]);

  // Footprint of a model on the floor (real GLB bounds, manifest size as fallback)
  const measureModel = useCallback(async (modelId) => {
    const def = catalog[modelId];
    try {
      if (def?.file) {
        const b = await measureModelBox(def.file);
        if (b) return b;
      }
    } catch (e) {
      console.warn('Could not measure model, using manifest size:', modelId, e);
    }
    const w = def?.w || 1, d = def?.d || 0.2;
    return { minX: -w / 2, maxX: w / 2, minZ: -d / 2, maxZ: d / 2 };
  }, [catalog]);

  // Drops the preset in the free spot closest to its original position, always
  // inside the floor. If there is no free spot, asks before stacking it.
  const handleLoadPreset = useCallback(async (preset) => {
    if (!preset?.items?.length) return;
    const current = sceneItemsRef.current || [];
    const floor   = floorSizeRef.current;
    const walls   = current.filter(i => i.type === 'wall' &&
      [i.x1, i.z1, i.x2, i.z2].every(Number.isFinite));
    const placed  = current.filter(i => i.type !== 'wall' && i.modelId &&
      Number.isFinite(i.x) && Number.isFinite(i.z));

    // Nothing on the floor yet (or floor size unknown): keep the preset as designed
    if ((!placed.length && !walls.length) || !floor?.w || !floor?.d) {
      addPresetItems(preset, 0, 0);
      return;
    }

    try {
      const ids = [...new Set([...preset.items, ...placed].map(i => i.modelId))];
      const boxes = {};
      await Promise.all(ids.map(async id => { boxes[id] = await measureModel(id); }));

      const presetRects   = preset.items.map(it => itemRect(it, boxes[it.modelId]));
      const occupiedRects = placed.map(it => itemRect(it, boxes[it.modelId]));
      const result = findFreeOffset({
        presetRects, occupiedRects, walls, floorW: floor.w, floorD: floor.d,
      });

      if (result.fits) addPresetItems(preset, result.dx, result.dz);
      else setOverlapPrompt({ preset });
    } catch (e) {
      console.error('Preset placement failed, adding it as designed:', e);
      addPresetItems(preset, 0, 0);
    }
  }, [addPresetItems, measureModel]);

  const addSceneItem = useCallback((modelId) => {
    const uid = `${modelId}_${Date.now()}`;
    setSceneItems(prev => {
      const next = [...prev, { uid, modelId, count: 1 }];
      pushHistory(next);
      return next;
    });
    checkTourAction('drop_model');
  }, [pushHistory, checkTourAction]);

  if (resumeList) {
    return <ResumeDialog recents={resumeList} onContinue={resumeContinue} onNew={resumeNew} />;
  }

  if (!catalogReady) {
    const { loaded, total } = loadProgress;
    const pct = total > 0 ? Math.round((loaded / total) * 100) : 0;
    return (
      <div style={{ position:'fixed', inset:0, background:'#ffffff', display:'flex', flexDirection:'column', alignItems:'center', justifyContent:'center', gap:16 }}>
        <img src={`${import.meta.env.BASE_URL}backdrop-logo.png`} style={{ height:48 }} alt="backdrop" />
        <div style={{ fontFamily:'Figtree,sans-serif', fontSize:14, color:'#aaa', marginTop:8 }}>
          {total > 0 ? `Loading models… ${loaded}/${total}` : 'Loading catalog…'}
        </div>
        <div style={{ width:200, height:4, background:'#e8e8e8', borderRadius:4, overflow:'hidden' }}>
          <div style={{ height:'100%', width:`${pct}%`, background:'#b48b31', borderRadius:4, transition:'width 0.3s ease' }} />
        </div>
      </div>
    );
  }

  if (!onboardingDone) {
    return <Onboarding config={CONFIG} presets={presets} onComplete={handleOnboardingComplete} />;
  }

  return (
    <>
    <div style={{ position: 'relative', width: '100%', height: '100%' }}>

      {/* Viewport — full screen background */}
      <div style={{ position: 'absolute', inset: 0, zIndex: 0 }}>
        <Viewport
          config={{ ...CONFIG, _catalogFlat: Object.values(catalog).filter(v => v && typeof v === 'object' && v.id) }}
          floorSize={floorSize}
          activePreset={activePreset}
          sceneItems={sceneItems}
          onSceneItemsChange={items => { setSceneItems(items); }}
          onCommit={items => { pushHistory(items); }}
          mode={mode}
          activeTool={activeTool}
          onToolChange={setActiveTool}
          onRadialMenu={(data) => {
            setRadialMenu(data ? { ...data, groupId: data.uid ? sceneItems.find(i=>i.uid===data.uid)?.groupId : null } : null);
            if (data) checkTourAction('open_radial');
          }}
          radialMenuWrapperRef={radialMenuWrapperRef}
          engRef={viewportEngRef}
          onSelect={() => checkTourAction('select_object')}
          captureMode={captureMode || aiLoading}
          gfxEdit={gfxEdit}
          onGfxPick={gfxSelectKey}
          onGfxBadge={gfxBadge}
        />
      </div>

      {/* AI Render — Capture Mode overlay */}
      {captureMode && (
        <div style={{ position: 'absolute', inset: 0, zIndex: 20, pointerEvents: 'none', animation: 'captureOverlayIn 0.4s ease' }}>
          {/* Dark mask — top */}
          <div style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: '15%', clipPath: 'inset(0 0 calc(100% - (100% - 30%) / 2 * 1) 0)', pointerEvents: 'none' }} />

          {/* SVG mask 4:3 viewfinder — calculado en JS para pixel-perfect */}
          {(() => {
            const vw = window.innerWidth, vh = window.innerHeight;
            const frameW = Math.round(Math.min(vw * 0.72, vh * 0.72 * 4/3));
            const frameH = Math.round(frameW * 3/4);
            const fx = Math.round((vw - frameW) / 2);
            const fy = Math.round((vh - frameH) / 2) - Math.round(vh * 0.04);
            const c = 22; // corner line length
            const r = 10; // border radius
            return (
              <svg style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
                <defs>
                  <mask id="vfMask">
                    <rect width="100%" height="100%" fill="white"/>
                    <rect x={fx} y={fy} width={frameW} height={frameH} rx={r} fill="black"/>
                  </mask>
                </defs>
                <rect width="100%" height="100%" fill="rgba(0,0,0,0.62)" mask="url(#vfMask)"/>
                {/* Esquinas */}
                {[[fx,fy,1,1],[fx+frameW,fy,-1,1],[fx,fy+frameH,1,-1],[fx+frameW,fy+frameH,-1,-1]].map(([x,y,dx,dy],i)=>(
                  <g key={i}>
                    <line x1={x} y1={y} x2={x+dx*c} y2={y} stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                    <line x1={x} y1={y} x2={x} y2={y+dy*c} stroke="white" strokeWidth="2.5" strokeLinecap="round"/>
                  </g>
                ))}
              </svg>
            );
          })()}

          {/* Banner inferior */}
          <div style={{
            position: 'absolute', bottom: 0, left: 0, right: 0,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            gap: '0.75rem',
            padding: '1.25rem 2rem',
            background: 'linear-gradient(to top, rgba(0,0,0,0.75) 0%, transparent 100%)',
            pointerEvents: 'all',
            animation: 'captureBannerIn 0.45s cubic-bezier(0.22,1,0.36,1)',
          }}>
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.2rem', marginRight: '0.25rem' }}>
              <span style={{
                color: 'white', fontSize: '0.9375rem', fontWeight: 400,
                fontFamily: "'Figtree', sans-serif",
                textShadow: '0 1px 4px rgba(0,0,0,0.5)',
              }}>
                Position your booth, then capture
              </span>
              <span style={{
                color: 'rgba(255,255,255,0.55)', fontSize: '0.75rem', fontWeight: 400,
                fontFamily: "'Figtree', sans-serif",
                textShadow: '0 1px 4px rgba(0,0,0,0.5)',
              }}>
                💡 Tip: use a front or side angle for best results
              </span>
            </div>
            {/* Zoom controls */}
            {[{detail:1,title:'Zoom in',path:<><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="11" y1="8" x2="11" y2="14"/><line x1="8" y1="11" x2="14" y2="11"/></>},{detail:-1,title:'Zoom out',path:<><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/><line x1="8" y1="11" x2="14" y2="11"/></>}].map(({detail,title,path})=>(
              <button key={detail} title={title}
                onClick={() => window.dispatchEvent(new CustomEvent('viewport:zoom', { detail }))}
                style={{
                  background: 'rgba(255,255,255,0.15)', color: 'white',
                  border: '1.5px solid rgba(255,255,255,0.4)',
                  borderRadius: '0.75rem', padding: '0.45rem 0.7rem',
                  cursor: 'pointer', backdropFilter: 'blur(8px)',
                  display: 'flex', alignItems: 'center', justifyContent: 'center',
                }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="2.5" strokeLinecap="round">{path}</svg>
              </button>
            ))}
            <button onClick={() => setCaptureMode(false)} style={{
              background: 'rgba(255,255,255,0.15)', color: 'white',
              border: '1.5px solid rgba(255,255,255,0.4)',
              borderRadius: '0.75rem', padding: '0.5rem 1.25rem',
              fontFamily: "'Figtree', sans-serif", fontWeight: 400, fontSize: '0.875rem',
              cursor: 'pointer', backdropFilter: 'blur(8px)',
            }}>Cancel</button>
            <button onClick={() => {
              const canvas = document.querySelector('canvas');
              if (!canvas) return;
              // 4:3 crop matching the viewfinder — use canvas internal resolution
              const dpr = window.devicePixelRatio || 1;
              const vw = canvas.width, vh = canvas.height;
              const cssW = vw / dpr, cssH = vh / dpr;
              const frameW = Math.round(Math.min(cssW * 0.72, cssH * 0.72 * 4/3));
              const frameH = Math.round(frameW * 3/4);
              const fx = Math.round((cssW - frameW) / 2);
              const fy = Math.round((cssH - frameH) / 2) - Math.round(cssH * 0.04);
              const x = Math.round(fx * dpr);
              const y = Math.round(fy * dpr);
              const w = Math.round(frameW * dpr);
              const h = Math.round(frameH * dpr);
              // Force render then read buffer on next frame
              viewportEngRef.current?.captureScreenshot?.();
              requestAnimationFrame(() => {
                const tmp = document.createElement('canvas');
                tmp.width = w; tmp.height = h;
                const ctx = tmp.getContext('2d');
                ctx.drawImage(canvas, x, y, w, h, 0, 0, w, h);
                const img = tmp.toDataURL('image/png');
                setAiCapture(img);
                setCaptureMode(false);
                setAiModalOpen(true);
              });
            }} style={{
              background: '#b48b31', color: 'white',
              border: 'none',
              borderRadius: '0.75rem', padding: '0.5rem 1.5rem',
              fontFamily: "'Figtree', sans-serif", fontWeight: 400, fontSize: '0.875rem',
              cursor: 'pointer',
            }}>Capture & Continue</button>
          </div>
        </div>
      )}

      {/* Capture mode animations */}
      {captureMode && (
        <style>{`
          @keyframes captureOverlayIn {
            from { opacity: 0; }
            to   { opacity: 1; }
          }
          @keyframes captureBannerIn {
            from { opacity: 0; transform: translateY(1.5rem); }
            to   { opacity: 1; transform: translateY(0); }
          }
        `}</style>
      )}

      {/* UI — floats over viewport */}
      <div style={{
        position: 'absolute', inset: 0, zIndex: 1,
        pointerEvents: 'none',
        display: captureMode ? 'none' : 'flex',
        flexDirection: 'row',
        paddingTop: '0.75rem',
        paddingBottom: '0.75rem',
        paddingLeft: '0rem',
        paddingRight: '0.75rem',
        gap: '0rem',
        boxSizing: 'border-box',
      }}>

        {/* Toolbar — absolute centered at bottom */}
        <div style={{ position: 'absolute', bottom: '0.75rem', left: 0, right: 0, display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: 10 }}>
          {gfxEdit ? (
            <button onClick={closeGraphic} style={{ pointerEvents:'all', border:0, background:'#b48b31', color:'#fff', fontFamily:'Figtree,sans-serif', fontWeight:700, fontSize:'0.95rem', borderRadius:999, padding:'0.7rem 1.9rem', cursor:'pointer', boxShadow:'0 4px 16px rgba(120,90,20,.3)' }}>Done</button>
          ) : (
          <Toolbar
            mode={mode}
            activeTool={activeTool}
            onToolChange={(t) => { setActiveTool(t); if (t === 'wall') checkTourAction('select_wall'); }}
            units={units}
            onUnitsChange={setUnits}
            onModeChange={(m) => { setMode(m); }}
          />
          )}
        </div>

        {/* Header — absolute centered over full viewport */}
        <div style={{ position: 'absolute', top: '0.75rem', left: 0, right: 0, display: 'flex', justifyContent: 'center', pointerEvents: 'none', zIndex: 10 }}>
          <div style={{ pointerEvents: 'all' }}>
            <Header
              config={CONFIG}
              projectName={projectName}
              onProjectNameChange={setProjectName}
              mode={mode}
              onModeChange={(m) => { setMode(m); viewportEngRef.current?.clearSelection?.(); if (m === 'draw') checkTourAction('switch_draw'); if (m === 'place') checkTourAction('switch_place'); }}
              canUndo={canUndo}
              canRedo={canRedo}
              onUndo={undo}
              onRedo={redo}
              onNew={handleNew}
              units={units}
              onUnitsChange={setUnits}
            />
          </div>
        </div>

        {/* Sidebar — fixed width, full height */}
        <div style={{ flexShrink: 0, width: 'clamp(300px, 23vw, 500px)', height: '100%', position: 'relative', pointerEvents: 'all' }}>
          {gfxEdit ? (
            <div style={{ height: '100%', paddingLeft: '0.75rem', boxSizing: 'border-box' }}>   {/* the same inset as the Sidebar's panel */}
              <GraphicEditor
                engRef={viewportEngRef}
                items={sceneItems}
                edit={gfxEdit}
                msg={gfxMsg}
                onSelectKey={gfxSelectKey}
                onRemovePanel={gfxBadge}
                onChange={(updater) => setSceneItems(updater)}
                onCommit={() => pushHistory(sceneItemsRef.current)}
                onApply={(updater) => setAndPush(updater)}
                onDone={closeGraphic}
              />
            </div>
          ) : (
          <Sidebar
            config={CONFIG}
            units={units}
            mode={mode}
            activeTool={activeTool}
            onToolChange={(t) => { setActiveTool(t); if (t === 'wall') checkTourAction('select_wall'); }}
            onAddProduct={addSceneItem}
            presets={presets}
            onLoadPreset={handleLoadPreset}
          />
          )}
        </div>

        {/* Center — viewport shows through */}
        <div style={{ flex: 1, minWidth: 0, minHeight: 0 }} />

        {/* Right panel — full height, BottomBar scrolls, Quote+Video fixed at bottom */}
        <div style={{
          flexShrink: 0,
          width: 'clamp(240px, 18vw, 400px)',
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: '0.75rem',
          pointerEvents: 'all',
          paddingRight: '0.75rem',
          boxSizing: 'border-box',
        }}>
          {/* BottomBar — scrolleable, takes remaining space */}
          <div style={{ flex: 1, minHeight: 0, position: 'relative', borderRadius: '1.25rem', overflow: 'hidden' }}>
            {/* Scroll container */}
            <div style={{
              height: '100%',
              overflowY: 'auto',
              overflowX: 'hidden',
              scrollbarWidth: 'none',
            }}>
              <BottomBar config={CONFIG} sceneItems={sceneItems} catalog={catalog}
                onSelectModel={modelId => viewportEngRef.current?.highlightModel(modelId)} />
            </div>
            {/* Fade at bottom */}
            <div style={{
              position: 'absolute',
              bottom: 0,
              left: 0,
              right: 0,
              height: '4rem',
              background: 'linear-gradient(to bottom, transparent, rgba(255,255,255,0.95))',
              borderRadius: '0 0 1.25rem 1.25rem',
              pointerEvents: 'none',
            }} />
          </div>
          {/* QuotePanel + VideoWidget — fixed at bottom */}
          <div style={{ flexShrink: 0, display: 'flex', flexDirection: 'column', gap: '0.75rem', width: '100%' }}>
            <QuotePanel
              config={CONFIG}
              sceneItems={sceneItems}
              catalog={catalog}
              projectName={projectName}
              onCaptureCorners={() => {
                viewportEngRef.current?.clearSelection?.();
                return viewportEngRef.current?.captureCorners?.({ w: floorSize?.w, d: floorSize?.d }) || [];
              }}
              onAIRender={() => { viewportEngRef.current?.clearSelection?.(); setCaptureMode(true); }} />
            <VideoWidget config={CONFIG} />
          </div>
        </div>

        {/* Radial menu overlay — floats over viewport */}
      {radialMenu && (() => {
          // Preset group — show Ungroup button instead of radial menu
          if (radialMenu.itemType === 'preset_group') {
            const btnStyle = (accent=false) => ({
              background: accent ? '#b48b31' : 'white',
              color: accent ? 'white' : '#1a1a1a',
              border: 'none', borderRadius: 10,
              width: 44, height: 44,
              display:'flex', alignItems:'center', justifyContent:'center',
              cursor:'pointer', boxShadow:'0 2px 8px rgba(0,0,0,0.12)',
              flexShrink: 0,
            });
            return (
              <div style={{ position:'absolute', inset:0, pointerEvents:'none', zIndex:9 }}>
                <div ref={radialMenuWrapperRef} style={{
                  position:'absolute',
                  left: radialMenu.x,
                  top: radialMenu.y,
                  transform:'translate(-50%, -110%)',
                  pointerEvents:'all',
                  display:'flex', gap:6, alignItems:'center',
                  background:'white', borderRadius:14, padding:6,
                  boxShadow:'0 4px 20px rgba(0,0,0,0.15)',
                }}>
                  {/* Ungroup */}
                  <button title="Ungroup" style={{...btnStyle(), flexDirection:'column', gap:2, width:52, height:52}} onClick={() => {
                    setSceneItems(prev => prev.map(i =>
                      i.groupId === radialMenu.groupId
                        ? { ...i, groupId: undefined, isPresetGroup: undefined }
                        : i
                    ));
                    setRadialMenu(null);
                  }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <rect x="2" y="2" width="8" height="8" rx="1"/><rect x="14" y="2" width="8" height="8" rx="1"/>
                      <rect x="2" y="14" width="8" height="8" rx="1"/><rect x="14" y="14" width="8" height="8" rx="1"/>
                    </svg>
                    <span style={{fontSize:9,color:'#666',fontWeight:600}}>Ungroup</span>
                  </button>
                  {/* Rotate */}
                  <button title="Rotate 90°" style={{...btnStyle(), flexDirection:'column', gap:2, width:52, height:52}} onClick={() => {
                    const gid = radialMenu.groupId;
                    setSceneItems(prev => prev.map(i => {
                      if (i.groupId !== gid) return i;
                      const cur = viewportEngRef.current?.getRotation?.(i.uid) ?? (i.rotY || 0);
                      const newRotY = cur + Math.PI/2;
                      viewportEngRef.current?.rotateObject(i.uid, newRotY);
                      return { ...i, rotY: newRotY };
                    }));
                  }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <path d="M21 2v6h-6"/><path d="M3 12a9 9 0 0 1 15-6.7L21 8"/>
                      <path d="M3 22v-6h6"/><path d="M21 12a9 9 0 0 1-15 6.7L3 16"/>
                    </svg>
                    <span style={{fontSize:9,color:'#666',fontWeight:600}}>Rotate</span>
                  </button>
                  {/* Color */}
                  <label title="Color" style={{ ...btnStyle(), flexDirection:'column', gap:2, width:52, height:52, position:'relative', overflow:'hidden', cursor:'pointer' }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
                      <circle cx="13.5" cy="6.5" r=".5"/><circle cx="17.5" cy="10.5" r=".5"/>
                      <circle cx="8.5" cy="7.5" r=".5"/><circle cx="6.5" cy="12.5" r=".5"/>
                      <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z"/>
                    </svg>
                    <span style={{fontSize:9,color:'#666',fontWeight:600,pointerEvents:'none'}}>Color</span>
                    <input type="color" style={{ position:'absolute', opacity:0, width:'100%', height:'100%', top:0, left:0, cursor:'pointer' }}
                      onChange={e => {
                        const color = e.target.value;
                        const gid = radialMenu.groupId;
                        setSceneItems(prev => prev.map(i => {
                          if (i.groupId !== gid) return i;
                          viewportEngRef.current?.applyColor(i.uid, color);
                          return { ...i, color };
                        }));
                      }} />
                  </label>
                  {/* Delete */}
                  <button title="Delete group" style={{...btnStyle(), flexDirection:'column', gap:2, width:52, height:52}} onClick={() => {
                    const gid = radialMenu.groupId;
                    const groupItems = sceneItems.filter(i => i.groupId === gid);
                    groupItems.forEach(i => viewportEngRef.current?.deleteContainer(i.uid));
                    setTimeout(() => {
                      setSceneItems(prev => prev.filter(i => i.groupId !== gid));
                    }, 380);
                    setRadialMenu(null);
                  }}>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2" strokeLinecap="round">
                      <polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/>
                    </svg>
                    <span style={{fontSize:9,color:'#f87171',fontWeight:600}}>Delete</span>
                  </button>
                  {/* Close */}
                  <button style={{ ...btnStyle(), color:'#aaa' }} onClick={() => setRadialMenu(null)} aria-label="Close">✕</button>
                </div>
              </div>
            );
          }

          const item    = catalog[radialMenu.modelId];
          const sceneItem = sceneItems.find(i => i.uid === radialMenu.uid);
          const socketPositions = radialMenu.socketPositions || {};
          const savedSocketStates = sceneItem?.socketStates || {};
          // Rename duplicate socket names: socket_lamp x4 → socket_lamp_0..3
          // Each gets its own position from the GLB empties array
          const socketNameCount = {};
          const manifestSockets = (item?.sockets || []).map(s => {
            const baseName = s.name;
            const allPositions = socketPositions[baseName] || [];
            const totalWithName = (item?.sockets||[]).filter(x=>x.name===baseName).length;
            const isDup = totalWithName > 1;
            const idx = socketNameCount[baseName] ?? 0;
            socketNameCount[baseName] = idx + 1;
            const uniqueName = isDup ? baseName + '_' + idx : baseName;
            const myPositions = isDup ? (allPositions[idx] ? [allPositions[idx]] : []) : allPositions;
            return {
              ...s,
              name: uniqueName,
              socketPositions: myPositions,
              state: savedSocketStates[uniqueName] || s.state || {},
            };
          });
          // Build toggle sockets — group toggle_[group]_[variant] into one toggle_group socket
          const toggleMeshes = radialMenu.toggleMeshes || [];
          const seenGroups = new Set();
          const toggleSockets = [];
          toggleMeshes.forEach(t => {
            if (t.group) {
              // Grouped toggle — emit one socket per group
              if (!seenGroups.has(t.group)) {
                seenGroups.add(t.group);
                const groupName = t.group;
                const variants = toggleMeshes.filter(m => m.group === groupName);
                const socketName = 'toggle_group_' + groupName;
                // Read saved state from sceneItem.toggleStates, fall back to live visibility
                const savedToggleState = sceneItem?.toggleStates?.[socketName];
                let activeIdx;
                if (savedToggleState != null) {
                  activeIdx = savedToggleState.activeIdx ?? 0;
                } else {
                  // Determine from which variant is currently visible
                  activeIdx = variants.findIndex(v => v.visible);
                  if (activeIdx < 0) activeIdx = 0;
                }
                toggleSockets.push({
                  name:     socketName,
                  behavior: 'toggle_group',
                  label:    groupName.charAt(0).toUpperCase() + groupName.slice(1),
                  variants: variants.map(v => ({
                    meshName: v.name,
                    label: v.variant.replace(/\.\d+$/, '').replace(/_/g,' ')
                      .replace(/\b\w/g, c => c.toUpperCase()),
                  })),
                  state:    { activeIdx },
                });
              }
            } else {
              // Simple toggle_mesh
              // Label overrides — match by base name (strip .001 suffix)
              const TOGGLE_LABELS = {
                'toggle_back_panel': 'Double Sided',
              };
              const baseName = t.name.replace(/\.\d+$/, '');
              console.log('[TOGGLE SOCKET]', t.name, 'baseName:', baseName, 'visible:', t.visible, 'label:', TOGGLE_LABELS[baseName]);
              const savedOn = sceneItem?.toggleStates?.[t.name];
              toggleSockets.push({
                name:     t.name,
                behavior: 'toggle_mesh',
                label:    TOGGLE_LABELS[baseName] || baseName.slice(7).replace(/_/g,' ').replace(/(?:^|\s)\w/g, c => c.toUpperCase()),
                state:    { on: savedOn != null ? savedOn : false },
              });
            }
          });
          const manifestNames = new Set(manifestSockets.map(s=>s.name));
          const sockets = [...manifestSockets, ...toggleSockets.filter(s=>!manifestNames.has(s.name))];
          return (
            <div style={{ position:'absolute', inset:0, pointerEvents:'none', zIndex:9 }}>
              <RadialMenu
                key={radialMenu.uid}
                x={radialMenu.x}
                y={radialMenu.y}
                modelName={item?.name || radialMenu.modelId || radialMenu.itemType || ''}
                sockets={sockets}
                accentColor={CONFIG.accentColor}
                units={units}
                initialRotY={radialMenu.initialRotY || 0}
                initialColor={radialMenu.initialColor || '#cccccc'}
                initialArrayState={radialMenu.initialArrayState || null}
                paintable={item?.paintable !== false}
                graphic={!!viewportEngRef.current?.gfx?.isPanel(radialMenu.uid)}
                itemType={radialMenu.itemType || null}
                wallProps={radialMenu.wallProps || null}
                initialActiveBtn={radialMenu.initialActiveBtn || null}
                wrapperRef={radialMenuWrapperRef}
                onAction={(action, data) => {
                  if (action === 'graphic') {
                    openGraphic(radialMenu.uid);
                  } else if (action === 'ungroup') {
                    setSceneItems(prev => prev.map(i =>
                      i.groupId === radialMenu.groupId
                        ? { ...i, groupId: undefined, isPresetGroup: undefined }
                        : i
                    ));
                    setRadialMenu(null);
                  } else if (action === 'del') {
                    const uid = radialMenu.uid;
                    const item = sceneItems.find(i => i.uid === uid);
                    const wallTypes = new Set(['wall','column','door']);
                    if (item && wallTypes.has(item.type)) {
                      const toRemove = new Set([uid]);
                      if (item.type === 'wall') {
                        if (item.groupId) sceneItems.filter(i => i.groupId === item.groupId).forEach(i => toRemove.add(i.uid));
                        sceneItems.filter(i => i.type === 'door' && toRemove.has(i.wallUid)).forEach(i => toRemove.add(i.uid));
                      }
                      setSceneItems(prev => prev.filter(i => !toRemove.has(i.uid)));
                      setRadialMenu(null);
                    } else {
                      const groupUids = item?.groupId
                        ? sceneItems.filter(i => i.groupId === item.groupId).map(i => i.uid)
                        : [uid];
                      groupUids.forEach(gid => viewportEngRef.current?.deleteContainer(gid));
                      setTimeout(() => {
                        const toRemove = new Set(groupUids);
                        setSceneItems(prev => prev.filter(i => !toRemove.has(i.uid)));
                      }, 380);
                      setRadialMenu(null);
                    }
                  } else if (action === 'wallProps') {
                    setSceneItems(prev => prev.map(i => {
                      if (i.uid !== radialMenu.uid) return i;
                      return { ...i, ...data };
                    }));
                  } else if (action === 'color') {
                    const item = sceneItems.find(i => i.uid === radialMenu.uid);
                    const wallTypes = new Set(['wall','column','door']);
                    if (item && wallTypes.has(item.type)) {
                      setSceneItems(prev => prev.map(i =>
                        i.uid === radialMenu.uid ? { ...i, color: data.color } : i
                      ));
                    } else {
                      viewportEngRef.current?.applyColor(radialMenu.uid, data.color);
                      setSceneItems(prev => prev.map(i =>
                        i.uid === radialMenu.uid ? { ...i, color: data.color } : i
                      ));
                    }
                  } else if (action === 'rotate') {
                    viewportEngRef.current?.rotateObject(radialMenu.uid, data.rotY);
                    setSceneItems(prev => prev.map(i =>
                      i.uid === radialMenu.uid ? { ...i, rotY: data.rotY } : i
                    ));
                  } else if (action === 'array') {
                    viewportEngRef.current?.applyArray(radialMenu.uid, data.count, data.spacing);
                  } else if (action === 'dup') {
                    const item = sceneItems.find(i => i.uid === radialMenu.uid);
                    if (item?.type === 'column') {
                      const newUid = `col_${Date.now()}`;
                      const newCol = { ...item, uid: newUid, x: item.x + 1, z: item.z + 1 };
                      setSceneItems(prev => [...prev, newCol]);
                    } else {
                      viewportEngRef.current?.duplicateObject(radialMenu.uid);
                    }
                  } else if (action === 'toggle_mesh') {
                    const srcItem = sceneItems.find(i => i.uid === radialMenu.uid);
                    const groupUids = srcItem?.groupId
                      ? sceneItems.filter(i => i.groupId === srcItem.groupId).map(i => i.uid)
                      : [radialMenu.uid];
                    groupUids.forEach(uid => viewportEngRef.current?.toggleMeshVisibility(uid, data.meshName, data.visible));
                  } else if (action === 'toggle_group') {
                    // Show active variant, hide all others — propagate to group
                    const srcItem = sceneItems.find(i => i.uid === radialMenu.uid);
                    const groupUids = srcItem?.groupId
                      ? sceneItems.filter(i => i.groupId === srcItem.groupId).map(i => i.uid)
                      : [radialMenu.uid];
                    data.variants.forEach((v, i) => {
                      groupUids.forEach(uid => viewportEngRef.current?.toggleMeshVisibility(uid, v.meshName, i === data.activeIdx));
                    });
                    // Persist toggle state
                    setSceneItems(prev => prev.map(i => {
                      if (!groupUids.includes(i.uid)) return i;
                      return { ...i, toggleStates: { ...(i.toggleStates||{}), [data.socketName]: { activeIdx: data.activeIdx } } };
                    }));
                  } else if (action === 'socket') {
                    const sockItem = catalog[radialMenu.modelId];
                    const baseName = data.name.replace(/_\d+$/, '');
                    const sockDef  = sockItem?.sockets?.find(s => s.name === baseName || s.name === data.name);
                    if (sockDef) {
                      // Find the pre-computed positions for this specific socket slot
                      const allSockets = manifestSockets;
                      const slotSocket = allSockets?.find(s => s.name === data.name);
                      const positions = slotSocket?.socketPositions || (radialMenu.socketPositions||{})[baseName] || [];
                      viewportEngRef.current?.applySocketToUids([radialMenu.uid], data.name, data.state, { ...sockDef, socketPositions: positions });
                      setSceneItems(prev => {
                        const clickedItem = prev.find(i => i.uid === radialMenu.uid);
                        const groupId = clickedItem?.groupId;
                        const targetUids = groupId
                          ? prev.filter(i => i.groupId === groupId).map(i => i.uid)
                          : [radialMenu.uid];
                        const next = prev.map(i => {
                          if (!targetUids.includes(i.uid)) return i;
                          return { ...i, socketStates: { ...(i.socketStates||{}), [data.name]: data.state } };
                        });
                        pushHistory(next);
                        return next;
                      });
                    }
                  } else if (action === 'units') {
                    setUnits(data.units);
                  }
                }}
                onClose={() => setRadialMenu(null)}
              />
            </div>
          );
        })()}

        {/* Tour disabled */}

      </div>
    </div>

      {/* AI Render Loading — mounted at root level, above everything */}
      {aiLoading && (
        <AIRenderLoading
          placeholderUrl={aiCapture}
          projectName={projectName}
          onComplete={(result) => {
            setAiLoading(false);
            setAiResult(result);
          }}
        />
      )}

      {/* AI Render Modal — mounted at root level, above everything */}
      {aiModalOpen && (
        <AIRenderModal
          captureDataUrl={aiCapture}
          exiting={aiModalExiting}
          onClose={() => setAiModalOpen(false)}
          onRecapture={() => { setAiModalOpen(false); setCaptureMode(true); }}
          onGenerate={(payload) => {
            setAiModalExiting(true);
            setTimeout(() => {
              setAiModalExiting(false);
              setAiModalOpen(false);
              setAiLoading(true);
              console.log('AI Render payload:', payload);
            }, 280);
          }}
        />
      )}

      {/* No free space for the preset: ask before stacking it on top */}
      {overlapPrompt && (
        <div
          onClick={() => setOverlapPrompt(null)}
          style={{
            position: 'fixed', inset: 0, zIndex: 10000,
            background: 'rgba(0,0,0,0.35)', backdropFilter: 'blur(2px)',
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            fontFamily: "'Figtree', sans-serif",
          }}
        >
          <div
            onClick={e => e.stopPropagation()}
            style={{
              background: '#fff', borderRadius: 16, padding: '24px 26px',
              width: 'min(380px, 90vw)', boxShadow: '0 20px 60px rgba(0,0,0,0.25)',
            }}
          >
            <div style={{ fontSize: 16, fontWeight: 800, color: '#1a1a1a', marginBottom: 8 }}>
              Not enough free space
            </div>
            <div style={{ fontSize: 13, color: '#666', lineHeight: 1.5, marginBottom: 20 }}>
              There's no empty spot on the floor for “{overlapPrompt.preset?.name || 'this preset'}”.
              Do you want to place it on top of what's already there?
            </div>
            <div style={{ display: 'flex', gap: 10 }}>
              <button
                onClick={() => setOverlapPrompt(null)}
                style={{
                  flex: 1, padding: '11px 14px', borderRadius: 12, border: 'none', cursor: 'pointer',
                  background: '#f3f3f3', color: '#666', fontWeight: 700, fontSize: 13,
                }}
              >
                Cancel
              </button>
              <button
                onClick={() => { addPresetItems(overlapPrompt.preset, 0, 0); setOverlapPrompt(null); }}
                style={{
                  flex: 1, padding: '11px 14px', borderRadius: 12, border: 'none', cursor: 'pointer',
                  background: '#b48b31', color: '#fff', fontWeight: 800, fontSize: 13,
                }}
              >
                Place it on top
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Hover tooltip */}
      {hoverTooltip && !captureMode && !gfxEdit && (
        <div style={{
          position: 'fixed',
          left: hoverTooltip.x + 14,
          top: hoverTooltip.y - 36,
          zIndex: 9999,
          background: 'rgba(20,20,20,0.82)',
          backdropFilter: 'blur(6px)',
          color: 'white',
          borderRadius: '0.5rem',
          padding: '0.15rem 0.4rem',
          fontSize: '0.625rem',
          fontFamily: "'Figtree', sans-serif",
          fontWeight: 400,
          pointerEvents: 'none',
          display: 'flex', alignItems: 'center', gap: '0.3rem',
          boxShadow: '0 2px 8px rgba(0,0,0,0.3)',
          whiteSpace: 'nowrap',
          animation: 'tooltipIn 0.15s ease',
        }}>
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="rgba(255,255,255,0.7)" strokeWidth="1.5" strokeLinecap="round">
            <path d="M4 4l6 18 3-7 7-3z"/>
          </svg>
          Right click for settings
        </div>
      )}
      <style>{`@keyframes tooltipIn { from { opacity:0; transform:translateY(4px); } to { opacity:1; transform:translateY(0); } }`}</style>
    </>
  )
}

// Small screens (phones) get a friendly notice instead of the editor.
// The editor isn't mounted at all, so no models are downloaded on mobile.
export default function App() {
  const isSmallScreen = useIsSmallScreen();
  if (isSmallScreen) return <MobileNotice config={CONFIG} />;
  return <AppMain />;
}
