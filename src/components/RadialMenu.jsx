import React, { useEffect, useRef } from 'react';
import { CONFIG } from '../config';

// ── Config (identical to prototype) ──────────────────────────
const CFG = {
  baseRadius:           65,
  radiusPerBtn:         5,
  minLabelGap:          80,
  radiusSpeed:          0.13,
  closeAnimDuration:    280,
  closeMinScale:        0.3,
  closeStagger:         30,
  nudgeDistance:        14,
  nudgeAngleRange:      80,
  selectPopScale:       1.28,
  selectPopUpDuration:  120,
  selectPopDownDuration:320,
};

const ACCENT = '#b48b31';

const BEHAVIOR_ICONS = {
  fixed:'ti-bulb', distribute:'ti-layout-rows', toggle_mesh:'ti-eye', toggle_group:'ti-eye',
  color:'ti-palette', positions:'ti-layout-columns',
  slide_y:'ti-arrows-up-down', slide_x:'ti-arrows-left-right', slide_z:'ti-arrows-move',
};

// ── Button definitions (no angle — assigned dynamically) ─────
const BASE_ACTIONS = [
  { id:'array',  icon:'ti-layout-columns',   label:'Repeat',    hasProps:true,  size:42 },
  { id:'color',  icon:'ti-palette',          label:'Color',     hasProps:true,  size:42 },
  { id:'rotate', icon:'ti-rotate-clockwise', label:'Rotate',    hasProps:false, size:42 },
  { id:'dup',    icon:'ti-copy',             label:'Duplicate', hasProps:false, size:42 },
  { id:'del',    icon:'ti-trash',            label:'Delete',    hasProps:false, size:42 },
];
const WALL_BASE = [
  { id:'color', icon:'ti-palette',     label:'Color',  hasProps:true,  size:42 },
  { id:'props', icon:'ti-adjustments', label:'Config', hasProps:true,  size:42 },
  { id:'del',   icon:'ti-trash',       label:'Delete', hasProps:false, size:42 },
];
const COLUMN_BASE = [
  { id:'color', icon:'ti-palette',     label:'Color',     hasProps:true,  size:42 },
  { id:'props', icon:'ti-adjustments', label:'Config',    hasProps:true,  size:42 },
  { id:'dup',   icon:'ti-copy',        label:'Duplicate', hasProps:false, size:42 },
  { id:'del',   icon:'ti-trash',       label:'Delete',    hasProps:false, size:42 },
];
const DOOR_BASE = [
  { id:'color', icon:'ti-palette',     label:'Color',  hasProps:true,  size:42 },
  { id:'props', icon:'ti-adjustments', label:'Config', hasProps:true,  size:42 },
  { id:'del',   icon:'ti-trash',       label:'Delete', hasProps:false, size:42 },
];

// Fixed counter-clockwise order starting from Delete, which is anchored at the
// bottom (90°). Standard actions keep the same order (and roughly the same
// angle) on every model; model-specific sockets fill the rest of the ring.
// Buttons stay evenly spaced, so the ring still grows/shrinks with the count.
const ACTION_ORDER = ['del', 'dup', 'rotate', 'graphic', 'color', 'props', 'array'];
const ANCHOR_ANGLE = 90; // bottom

function distributeAngles(btns) {
  const rank = id => { const i = ACTION_ORDER.indexOf(id); return i < 0 ? ACTION_ORDER.length : i; };
  // Stable sort: actions by fixed rank, sockets after them in manifest order
  const ordered = btns.map((b, i) => ({ b, i }))
    .sort((x, y) => rank(x.b.id) - rank(y.b.id) || x.i - y.i)
    .map(x => x.b);
  const step = 360 / ordered.length;
  const placed = ordered.map((b, i) => ({ ...b, angle: ANCHOR_ANGLE - step * i }));
  // Array order drives keyboard navigation: sort clockwise starting at the top
  const norm = a => ((a + 90) % 360 + 360) % 360;
  return placed.sort((x, y) => norm(x.angle) - norm(y.angle));
}

function buildButtons(sockets=[], itemType=null, paintable=true, graphic=false) {
  if (itemType === 'wall')   return distributeAngles(WALL_BASE);
  if (itemType === 'column') return distributeAngles(COLUMN_BASE);
  if (itemType === 'door')   return distributeAngles(DOOR_BASE);

  // Group sockets with same label into one button
  const groups = {};
  sockets.filter(s => CONFIG.enableShelves || s.behavior !== 'distribute').forEach(s => {
    const label = s.label || s.name;
    if (!groups[label]) groups[label] = [];
    groups[label].push(s);
  });

  let baseActions = paintable ? BASE_ACTIONS : BASE_ACTIONS.filter(b => b.id !== 'color');
  if (graphic) { const at = baseActions.findIndex(b => b.id === 'color') + 1; baseActions = [...baseActions.slice(0, at), { id:'graphic', icon:'ti-photo', label:'Graphic', hasProps:false, size:42 }, ...baseActions.slice(at)]; }
  const socketBtns = Object.entries(groups).map(([label, members]) => {
    if (members.length === 1) {
      const s = members[0];
      return { id: s.name, icon: BEHAVIOR_ICONS[s.behavior]||'ti-adjustments',
        label, size: 48, hasProps: s.behavior !== 'fixed', socket: s };
    }
    // Multiple sockets with same label — group button, always opens panel
    return { id: `group_${label}`, icon: BEHAVIOR_ICONS[members[0].behavior]||'ti-bulb',
      label, size: 48, hasProps: true, socketGroup: members };
  });
  // Base actions in fixed order from the bottom, sockets fill the rest — evenly spaced
  const merged = [...baseActions, ...socketBtns];
  return distributeAngles(merged);
}

function angleDiff(a,b) { let d=((b-a)+180)%360-180; return d<-180?d+360:d; }

const PRESET_COLORS = [
  '#2e6db8','#f5f0e8','#1a1a1a','#ffffff','#d45a20',
  '#2e7a52','#8b2e6b','#e0a020','#555555','#0f2d52',
];

function buildCardHTML(modelName, activeBtnId, buttons, socketStates, currentColor='#3a6ea5', currentRotY=0, arrayState={count:1,spacing:0}, units='ft', wallProps=null, stackable=false) {
  const UNITS_MAP = { m:{label:'m',factor:1}, ft:{label:'ft',factor:3.28084}, cm:{label:'cm',factor:100}, inch:{label:'in',factor:39.3701} };
  const u = UNITS_MAP[units] || UNITS_MAP.m;
  const spacingDisplay = (arrayState.spacing * u.factor).toFixed(units==='m'?2:1);

  if (!activeBtnId) return `<div style="text-align:center;font-size:9px;color:#1a1a1a;">${modelName}</div>`;

  // Wall/column/door props card
  if (activeBtnId === 'props' && wallProps) {
    const wp = wallProps;
    const isWall = wp.itemType === 'wall';
    const isDoor = wp.itemType === 'door';
    const isCol  = wp.itemType === 'column';
    const hDisplay = (wp.height * u.factor).toFixed(units==='m'?2:1);
    const tDisplay = wp.thickness != null ? (wp.thickness * u.factor).toFixed(units==='m'?3:2) : null;
    return `
      <div style="text-align:center;font-size:9px;color:#1a1a1a;margin-bottom:4px;">${modelName}</div>
      <div style="font-weight:900;font-size:12px;color:#1a1a1a;margin-bottom:8px;">Properties</div>
      <div style="display:flex;flex-direction:column;gap:8px;min-width:140px;">
        ${isWall||isCol ? `
        <div>
          <div style="font-size:9px;color:#6b6b6b;margin-bottom:3px;">Height (${u.label})</div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button id="rm_h_dec" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;cursor:pointer;">&#8722;</button>
            <span id="rm_h_val" style="font-weight:700;font-size:14px;min-width:36px;text-align:center;">${hDisplay}</span>
            <button id="rm_h_inc" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;cursor:pointer;">+</button>
          </div>
        </div>` : ''}
        ${isWall ? `
        <div>
          <div style="font-size:9px;color:#6b6b6b;margin-bottom:3px;">Thickness (${u.label})</div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button id="rm_t_dec" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;cursor:pointer;">&#8722;</button>
            <span id="rm_t_val" style="font-weight:700;font-size:14px;min-width:36px;text-align:center;">${tDisplay}</span>
            <button id="rm_t_inc" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;cursor:pointer;">+</button>
          </div>
        </div>
        <div>
          <div id="rm_glass_label" style="font-size:9px;color:#6b6b6b;margin-bottom:3px;">Glass — ${Math.round((wp.glassRatio||0)*100)}%</div>
          <input id="rm_glass" type="range" min="0" max="1" step="0.01" value="${wp.glassRatio||0}"
            style="width:100%;accent-color:#b48b31;" />
        </div>` : ''}
        ${isDoor ? `
        <div>
          <div id="rm_open_label" style="font-size:9px;color:#6b6b6b;margin-bottom:3px;">Open — ${Math.round(wp.openAngle||45)}°</div>
          <input id="rm_open" type="range" min="-90" max="90" step="1" value="${wp.openAngle||45}"
            style="width:100%;accent-color:#b48b31;" />
        </div>` : ''}
        ${isCol ? `
        <div>
          <div style="font-size:9px;color:#6b6b6b;margin-bottom:3px;">Width (${u.label})</div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button id="rm_w_dec" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;cursor:pointer;">&#8722;</button>
            <span id="rm_w_val" style="font-weight:700;font-size:14px;min-width:36px;text-align:center;">${((wp.width||0.3)*u.factor).toFixed(units==='m'?2:1)}</span>
            <button id="rm_w_inc" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;cursor:pointer;">+</button>
          </div>
        </div>
        <div>
          <div style="font-size:9px;color:#6b6b6b;margin-bottom:3px;">Shape</div>
          <div style="display:flex;gap:4px;">
            <button id="rm_sq" style="flex:1;padding:4px;border-radius:6px;border:none;font-size:10px;cursor:pointer;
              background:${wp.shape==='square'?'#1a1a1a':'#f0f0f0'};color:${wp.shape==='square'?'white':'#666'};">Square</button>
            <button id="rm_ci" style="flex:1;padding:4px;border-radius:6px;border:none;font-size:10px;cursor:pointer;
              background:${wp.shape==='circle'?'#1a1a1a':'#f0f0f0'};color:${wp.shape==='circle'?'white':'#666'};">Circle</button>
          </div>
        </div>` : ''}
      </div>`;
  }

  if (activeBtnId === 'array') return `
    <div style="text-align:center;font-size:9px;color:#1a1a1a;margin-bottom:6px;">${modelName}</div>
    <div style="font-weight:900;font-size:12px;color:#1a1a1a;margin-bottom:8px;">Repeat</div>
    <div style="display:flex;flex-direction:column;gap:8px;">
      <div>
        <div style="font-size:9px;color:#6b6b6b;margin-bottom:4px;">Count</div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button id="rm_arr_dec" style="width:26px;height:26px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">&#8722;</button>
          <span id="rm_arr_count" style="font-weight:900;font-size:20px;color:#1a1a1a;min-width:24px;text-align:center;">${arrayState.count}</span>
          <button id="rm_arr_inc" style="width:26px;height:26px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">+</button>
        </div>
      </div>
      ${stackable ? `<div>
        <div style="font-size:9px;color:#6b6b6b;margin-bottom:4px;">Rows (up)</div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button id="rm_rows_dec" style="width:26px;height:26px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">&#8722;</button>
          <span id="rm_rows_count" style="font-weight:900;font-size:20px;color:#1a1a1a;min-width:24px;text-align:center;">${arrayState.rows || 1}</span>
          <button id="rm_rows_inc" style="width:26px;height:26px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">+</button>
        </div>
      </div>` : ''}
      ${stackable ? '' : `      <div>
        <div style="font-size:9px;color:#6b6b6b;margin-bottom:4px;">Spacing (${u.label})</div>
        <div style="display:flex;align-items:center;gap:8px;">
          <button id="rm_sp_dec" style="width:26px;height:26px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">&#8722;</button>
          <span id="rm_sp_val" style="font-weight:900;font-size:16px;color:#1a1a1a;min-width:32px;text-align:center;">${spacingDisplay}</span>
          <button id="rm_sp_inc" style="width:26px;height:26px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">+</button>
        </div>
      </div>
      `}
      <div style="border-top:1px solid #f0f0f0;padding-top:8px;">
        <div style="font-size:9px;color:#6b6b6b;margin-bottom:5px;">Units</div>
        <div style="display:flex;gap:4px;">
          ${['m','ft','cm','in'].map(ul => {
            const key = ul === 'in' ? 'inch' : ul;
            const active = key === units;
            return `<button id="rm_unit_${key}" style="flex:1;padding:4px 0;border-radius:6px;border:none;font-size:10px;font-weight:${active?700:500};cursor:pointer;background:${active?'#1a1a1a':'#f0f0f0'};color:${active?'white':'#666'};">${ul}</button>`;
          }).join('')}
        </div>
      </div>
    </div>`;

  if (activeBtnId === 'rotate') return `
    <div style="text-align:center;font-size:9px;color:#1a1a1a;margin-bottom:4px;">${modelName}</div>
    <div style="font-weight:900;font-size:12px;color:#1a1a1a;margin-bottom:8px;">Rotate</div>
    <div style="display:flex;align-items:center;gap:8px;">
      <button id="rm_rot_left"  style="width:32px;height:32px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">&#8635;</button>
      <div id="rm_rot_val" style="font-weight:900;font-size:14px;color:#1a1a1a;min-width:44px;text-align:center;">${Math.round(currentRotY * 180/Math.PI)}&#176;</div>
      <button id="rm_rot_right" style="width:32px;height:32px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">&#8634;</button>
    </div>`;

  if (activeBtnId === 'color') return `
    <div style="text-align:center;font-size:9px;color:#1a1a1a;margin-bottom:6px;">${modelName}</div>
    <div style="font-weight:900;font-size:12px;color:#1a1a1a;margin-bottom:8px;">Color</div>
    <div style="display:flex;gap:5px;flex-wrap:wrap;justify-content:center;max-width:120px;">
      ${PRESET_COLORS.map(c=>`
        <div id="rm_color_${c.replace('#','')}" data-color="${c}"
          style="width:20px;height:20px;border-radius:50%;background:${c};cursor:pointer;
          border:2px solid ${c===currentColor?'#1a1a1a':'transparent'};
          transform:scale(${c===currentColor?1.15:1});transition:transform 0.15s;"></div>
      `).join('')}
    </div>
    <div style="display:flex;align-items:center;gap:6px;margin-top:8px;">
      <input id="rm_color_custom" type="color" value="${currentColor}"
        style="width:24px;height:24px;border:none;border-radius:4px;cursor:pointer;padding:0;">
      <span style="font-size:9px;color:#6b6b6b;">Custom</span>
    </div>`;

  const btn = buttons.find(b=>b.id===activeBtnId);
  if (!btn) return `<div style="text-align:center;font-size:9px;color:#1a1a1a;">${modelName}</div>`;

  // Socket group — grid of individual toggles
  if (btn.socketGroup) {
    const members = btn.socketGroup;
    const label = btn.label;
    return `
      <div style="text-align:center;font-size:9px;color:#1a1a1a;margin-bottom:4px;">${modelName}</div>
      <div style="font-weight:900;font-size:12px;color:#1a1a1a;margin-bottom:8px;">${label}</div>
      <div style="display:grid;grid-template-columns:repeat(2,1fr);gap:6px;width:100px;">
        ${members.map((s, i) => {
          const on = (socketStates[s.name] || s.state || {}).on;
          return `<div id="rm_grp_${s.name.replace(/\./g,'_')}"
            data-socket="${s.name}"
            style="width:44px;height:44px;border-radius:8px;cursor:pointer;
              background:${on ? ACCENT : '#e8e8e8'};
              display:flex;align-items:center;justify-content:center;
              font-size:11px;font-weight:700;color:${on ? 'white' : '#666'};
              border:2px solid ${on ? ACCENT : 'transparent'};
              transition:all 0.15s;">
            ${i + 1}
          </div>`;
        }).join('')}
      </div>
      <div style="font-size:9px;color:#6b6b6b;margin-top:6px;">Tap to toggle each</div>`;
  }

  if (!btn.socket) return `<div style="text-align:center;font-size:9px;color:#1a1a1a;">${modelName}</div>`;
  const s = btn.socket, state = socketStates[s.name] || s.state || {};

  if (s.behavior === 'fixed' || s.behavior === 'toggle_mesh') {
    const isMeshToggle = s.behavior === 'toggle_mesh';
    // toggle_mesh: visible=false is the default, so on=true means visible — display is normal
    // but the mesh starts visible, so we invert the display for toggle_mesh
    const on = state.on;
    return `
      <div style="text-align:center;font-size:9px;color:#1a1a1a;margin-bottom:4px;">${modelName}</div>
      <div style="font-weight:900;font-size:12px;color:#1a1a1a;">${s.label}</div>
      <div style="display:flex;align-items:center;gap:8px;margin-top:6px;">
        <div id="rm_toggle_${s.name}" style="width:34px;height:18px;border-radius:9px;position:relative;cursor:pointer;background:${on?ACCENT:'#e0e0e0'};transition:background 0.2s;flex-shrink:0;">
          <div style="position:absolute;width:14px;height:14px;border-radius:50%;background:white;top:2px;left:${on?'18px':'2px'};transition:left 0.2s;"></div>
        </div>
        <span style="font-size:11px;color:#666;">${on?'On':'Off'}</span>
      </div>`;
  }
  if (s.behavior === 'distribute') {
    const count   = state.count   ?? 0;
    const spacing = state.spacing ?? 0.15;
    const baseY   = state.baseY   ?? 0;
    const UNITS_MAP2 = { m:{factor:1}, ft:{factor:3.28084}, cm:{factor:100}, inch:{factor:39.3701} };
    const u = UNITS_MAP2[units] || UNITS_MAP2.ft;
    const spDisplay  = (spacing * u.factor).toFixed(units==='m'?2:1);
    const baseDisplay= (baseY   * u.factor).toFixed(units==='m'?2:1);
    return `
      <div style="text-align:center;font-size:9px;color:#6b6b6b;margin-bottom:2px;">${modelName}</div>
      <div style="font-weight:900;font-size:12px;color:#1a1a1a;margin-bottom:6px;">${s.label}</div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
        <button id="rm_dec_${s.name}" style="width:26px;height:26px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">&#8722;</button>
        <span id="rm_count_${s.name}" style="font-weight:900;font-size:22px;color:#1a1a1a;min-width:24px;text-align:center;">${count}</span>
        <button id="rm_inc_${s.name}" style="width:26px;height:26px;border-radius:50%;border:none;background:#f0f0f0;font-size:16px;cursor:pointer;">+</button>
      </div>
      <div style="font-size:10px;color:#666;margin-bottom:2px;">Spacing (${units})</div>
      <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px;">
        <button id="rm_sp_dec_${s.name}" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;font-size:14px;cursor:pointer;">&#8722;</button>
        <span id="rm_sp_val_${s.name}" style="font-weight:700;font-size:14px;color:#1a1a1a;min-width:28px;text-align:center;">${spDisplay}</span>
        <button id="rm_sp_inc_${s.name}" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;font-size:14px;cursor:pointer;">+</button>
      </div>
      <div style="font-size:10px;color:#666;margin-bottom:2px;">Base height (${units})</div>
      <div style="display:flex;align-items:center;gap:8px;">
        <button id="rm_by_dec_${s.name}" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;font-size:14px;cursor:pointer;">&#8722;</button>
        <span id="rm_by_val_${s.name}" style="font-weight:700;font-size:14px;color:#1a1a1a;min-width:28px;text-align:center;">${baseDisplay}</span>
        <button id="rm_by_inc_${s.name}" style="width:22px;height:22px;border-radius:50%;border:none;background:#f0f0f0;font-size:14px;cursor:pointer;">+</button>
      </div>`;
  }
  if (s.behavior === 'positions') {
    const positions = s.socketPositions || [];
    const total     = positions.length; // number of Blender empties
    const posIdx    = state.positionIndex ?? -1; // -1 = off
    const labels    = positions.map((p,i) => p.name.replace(/.*\./, '') || (i+1));
    return `
      <div style="text-align:center;font-size:9px;color:#1a1a1a;margin-bottom:4px;">${modelName}</div>
      <div style="font-weight:900;font-size:12px;color:#1a1a1a;margin-bottom:8px;">${s.label}</div>
      <div style="margin-bottom:8px;">
        <div style="display:flex;justify-content:space-between;font-size:10px;color:#6b6b6b;margin-bottom:4px;">
          <span>Off</span>
          <span>${posIdx < 0 ? 'Off' : 'Position ' + (posIdx+1) + ' / ' + total}</span>
          <span>${total}</span>
        </div>
        <input id="rm_pos_${s.name}" type="range" min="-1" max="${total-1}" step="1" value="${posIdx}"
          style="width:100%;accent-color:#b48b31;" />
      </div>
      <div style="display:flex;gap:4px;flex-wrap:wrap;">
        <button id="rm_pos_off_${s.name}" style="flex:1;padding:4px 8px;border-radius:6px;border:none;font-size:11px;cursor:pointer;
          background:${posIdx===-1?'#1a1a1a':'#f0f0f0'};color:${posIdx===-1?'white':'#666'};">Off</button>
        ${positions.map((p,i) => `
          <button id="rm_pos_${i}_${s.name}" style="flex:1;padding:4px 8px;border-radius:6px;border:none;font-size:11px;cursor:pointer;
            background:${posIdx===i?'#b48b31':'#f0f0f0'};color:${posIdx===i?'white':'#666'};">
            ${p.name.split('.').pop()}
          </button>
        `).join('')}
      </div>`;
  }
  if (s.behavior === 'toggle_group') {
    const variants = s.variants || [];
    const activeIdx = state.activeIdx ?? 0;
    const isAlt = activeIdx === 1;
    return `
      <div style="text-align:center;font-size:9px;color:#1a1a1a;margin-bottom:4px;">${modelName}</div>
      <div style="font-weight:900;font-size:12px;color:#1a1a1a;">${s.label}</div>
      <div style="display:flex;align-items:center;gap:8px;margin-top:8px;">
        <span style="font-size:11px;color:#666;min-width:36px;">${variants[0]?.label || ''}</span>
        <div id="rm_tg_${s.name.replace(/[^a-zA-Z0-9]/g,'_')}" style="width:34px;height:18px;border-radius:9px;position:relative;cursor:pointer;background:${isAlt?ACCENT:'#e0e0e0'};transition:background 0.2s;flex-shrink:0;">
          <div style="position:absolute;width:14px;height:14px;border-radius:50%;background:white;top:2px;left:${isAlt?'18px':'2px'};transition:left 0.2s;"></div>
        </div>
        <span style="font-size:11px;color:#666;min-width:36px;">${variants[1]?.label || ''}</span>
      </div>`;
  }
  return `<div style="text-align:center;font-size:9px;color:#1a1a1a;">${modelName}</div>`;
}


// ── React wrapper — pure DOM inside ──────────────────────────
export default function RadialMenu({ stackable=false, x, y, modelName, sockets=[], onAction, onClose, wrapperRef, initialColor='#3a6ea5', initialRotY=0, units='ft', initialArrayState=null, itemType=null, wallProps=null, initialActiveBtn=null, paintable=true, graphic=false }) {
  const rootRef     = useRef(null);
  const paintableRef = useRef(paintable);
  paintableRef.current = paintable;
  const graphicRef = useRef(graphic);
  graphicRef.current = graphic;
  const unitsRef    = useRef(units);
  const stateRef    = useRef({
    open:false, closing:false, activeBtn:null,
    currentR:0, targetR:0,
    radiusRaf:null, closeTimeout:null,
    buttons:[], btnEls:{}, circleEls:{}, cardEl:null,
    currentColor: initialColor,
    currentRotY:  initialRotY,
    arrayState: initialArrayState ? { count: initialArrayState.count, rows: initialArrayState.rows || 1, spacing: initialArrayState.spacing } : { count: 1, rows: 1, spacing: 0 },
    socketStates: Object.fromEntries(sockets.map(s=>[s.name,{
      ...(s.behavior==='distribute' ? { spacing: 0.15, baseY: 0, count: 0 } : {}),
      ...(s.state||{})
    }])),
  });

  // Keep unitsRef current and refresh card when units change
  useEffect(() => {
    unitsRef.current = units;
    const state = stateRef.current;
    if (state.cardEl && state.activeBtn) {
      state.cardEl.innerHTML = buildCardHTML(modelName, state.activeBtn, state.buttons, state.socketStates, state.currentColor, state.currentRotY, state.arrayState, units, state.wallProps, stackable);
      state._bindCardEvents?.();
    }
  }, [units]);

  useEffect(() => {
    const root  = rootRef.current;
    const state = stateRef.current;
    if (!root) return;

    state.buttons = buildButtons(sockets, itemType, paintableRef.current, graphicRef.current);
    state.wallProps = wallProps ? { ...wallProps } : null;
    if (initialActiveBtn) { state.activeBtn = initialActiveBtn; }

    // ── Radius animation ──────────────────────────────────
    function animateRadius() {
      const diff = state.targetR - state.currentR;
      if (Math.abs(diff) > 0.4) {
        state.currentR += diff * CFG.radiusSpeed;
        updateAllBtnPositions();
        state.radiusRaf = requestAnimationFrame(animateRadius);
      } else {
        state.currentR = state.targetR;
        updateAllBtnPositions();
      }
    }

    function updateAllBtnPositions() {
      if (state.shieldEl) { const d = Math.max(0, state.currentR * 2 + 76); state.shieldEl.style.width = state.shieldEl.style.height = d + 'px'; }
      state.buttons.forEach(b => {
        const el = state.btnEls[b.id];
        if (!el) return;
        const rad = b.angle * Math.PI / 180;
        el.style.left = (state.currentR * Math.cos(rad)) + 'px';
        el.style.top  = (state.currentR * Math.sin(rad)) + 'px';
      });
    }

    function applyHoverNudge(hoverId) {
      state.buttons.forEach(b => {
        const el = state.btnEls[b.id];
        if (!el) return;
        const rad = b.angle * Math.PI / 180;
        const bx  = state.currentR * Math.cos(rad);
        const by  = state.currentR * Math.sin(rad);
        if (b.id === hoverId || !hoverId) { el.style.left=bx+'px'; el.style.top=by+'px'; return; }
        const hb = state.buttons.find(x=>x.id===hoverId);
        if (!hb) return;
        const diff = angleDiff(hb.angle, b.angle), absDiff = Math.abs(diff);
        if (absDiff < CFG.nudgeAngleRange) {
          const nudge = (1 - absDiff/CFG.nudgeAngleRange) * CFG.nudgeDistance;
          const sign  = diff > 0 ? 1 : -1;
          const hr    = hb.angle * Math.PI / 180;
          el.style.left = (bx - Math.sin(hr)*sign*nudge) + 'px';
          el.style.top  = (by + Math.cos(hr)*sign*nudge) + 'px';
        } else { el.style.left=bx+'px'; el.style.top=by+'px'; }
      });
    }

    function popScale(circleEl) {
      if (!circleEl) return;
      circleEl.style.transition = `transform ${CFG.selectPopUpDuration}ms cubic-bezier(0.2,0,0.4,1)`;
      circleEl.style.transform  = `scale(${CFG.selectPopScale})`;
      setTimeout(() => {
        circleEl.style.transition = `transform ${CFG.selectPopDownDuration}ms cubic-bezier(0.34,1.4,0.64,1)`;
        circleEl.style.transform  = 'scale(1)';
      }, CFG.selectPopUpDuration);
    }

    function setActiveBtn(id, circleEl) {
      state.activeBtn = id;
      // Update card HTML first so we can measure it
      if (state.cardEl) {
        state.cardEl.innerHTML = buildCardHTML(modelName, state.activeBtn, state.buttons, state.socketStates, state.currentColor, state.currentRotY, state.arrayState, unitsRef.current, state.wallProps, stackable);
        bindCardEvents();
      }
      // Measure after browser renders the new card content
      requestAnimationFrame(() => {
        state.targetR = getRadius(id);
        root.dataset.ringMax = String(Math.round(state.targetR + 38));   // current outer radius (grows with the open card): Viewport keeps it inside the free canvas
        cancelAnimationFrame(state.radiusRaf);
        animateRadius();
      });
      Object.entries(state.circleEls).forEach(([btnId, cel]) => {
        if (!cel) return;
        cel.style.background = btnId === id ? ACCENT : 'white';
        const icon = cel.querySelector('i');
        if (icon) icon.style.color = btnId === id ? 'white' : '#1a1a1a';
      });
      state.buttons.forEach(bb => {
        const e = state.btnEls[bb.id];
        if (e && e.hasAttribute('aria-expanded')) e.setAttribute('aria-expanded', bb.id === id ? 'true' : 'false');
      });
      if (id && state._kbd) requestAnimationFrame(() => cardFocusables()[0]?.focus());
      if (circleEl) popScale(circleEl);
    }

    function getRadius(active) {
      const n = state.buttons.length;
      // Open the ring enough that neighbouring labels don't overlap: the chord
      // between two adjacent buttons must be at least CFG.minLabelGap px.
      const byGap = n > 1 ? CFG.minLabelGap / (2 * Math.sin(Math.PI / n)) : 0;
      const base = Math.max(CFG.baseRadius + Math.max(0, n-4)*CFG.radiusPerBtn, byGap);
      if (!active) return base;
      // Measure actual card size to ensure buttons clear it
      if (state.cardEl) {
        const rect = state.cardEl.getBoundingClientRect();
        const halfDiag = Math.sqrt(rect.width*rect.width + rect.height*rect.height) / 2;
        return Math.max(base + 20, halfDiag + 30);
      }
      return base + 20;
    }

    function refreshCard() {
      if (state.cardEl) {
        state.cardEl.innerHTML = buildCardHTML(modelName, state.activeBtn, state.buttons, state.socketStates, state.currentColor, state.currentRotY, state.arrayState, unitsRef.current, state.wallProps, stackable);
        bindCardEvents();
      }
    }

    function bindCardEvents() {
      state._bindCardEvents = bindCardEvents; // expose for units refresh
      // Array
      const UNITS_MAP = { m:{factor:1}, ft:{factor:3.28084}, cm:{factor:100}, inch:{factor:39.3701} };
      const uf = UNITS_MAP[unitsRef.current]?.factor || 1;
      const SPACING_STEP = 1 / uf; // 1 unit in meters

      const arrDec = document.getElementById('rm_arr_dec');
      const arrInc = document.getElementById('rm_arr_inc');
      const spDec  = document.getElementById('rm_sp_dec');
      const spInc  = document.getElementById('rm_sp_inc');

      const rowsDec = document.getElementById('rm_rows_dec'), rowsInc = document.getElementById('rm_rows_inc');
      if (rowsDec) rowsDec.onclick = () => {
        state.arrayState.rows = Math.max(1, (state.arrayState.rows || 1) - 1);
        onAction?.('array', { ...state.arrayState });
        refreshCard();
      };
      if (rowsInc) rowsInc.onclick = () => {
        state.arrayState.rows = Math.min(12, (state.arrayState.rows || 1) + 1);
        onAction?.('array', { ...state.arrayState });
        refreshCard();
      };
      if (arrDec) arrDec.onclick = () => {
        state.arrayState.count = Math.max(1, state.arrayState.count - 1);
        onAction?.('array', { ...state.arrayState });
        refreshCard();
      };
      if (arrInc) arrInc.onclick = () => {
        state.arrayState.count = Math.min(20, state.arrayState.count + 1);
        onAction?.('array', { ...state.arrayState });
        refreshCard();
      };
      if (spDec) spDec.onclick = () => {
        state.arrayState.spacing = Math.max(0, parseFloat((state.arrayState.spacing - SPACING_STEP).toFixed(4)));
        onAction?.('array', { ...state.arrayState });
        refreshCard();
      };
      if (spInc) spInc.onclick = () => {
        state.arrayState.spacing = parseFloat((state.arrayState.spacing + SPACING_STEP).toFixed(4));
        onAction?.('array', { ...state.arrayState });
        refreshCard();
      };

      // Unit buttons
      ['m','ft','cm','inch'].forEach(key => {
        const el = document.getElementById(`rm_unit_${key}`);
        if (el) el.onclick = () => {
          onAction?.('units', { units: key });
        };
      });
      const rotLeft  = document.getElementById('rm_rot_left');
      const rotRight = document.getElementById('rm_rot_right');
      if (rotLeft) rotLeft.onclick = () => {
        state.currentRotY -= Math.PI/4;
        onAction?.('rotate', { rotY: state.currentRotY });
        refreshCard();
      };
      if (rotRight) rotRight.onclick = () => {
        state.currentRotY += Math.PI/4;
        onAction?.('rotate', { rotY: state.currentRotY });
        refreshCard();
      };

      // Color presets
      PRESET_COLORS.forEach(c => {
        const el = document.getElementById(`rm_color_${c.replace('#','')}`);
        if (el) el.onclick = () => {
          state.currentColor = c;
          onAction?.('color', { color: c });
          refreshCard();
        };
      });
      // Custom color
      const customInput = document.getElementById('rm_color_custom');
      if (customInput) customInput.oninput = () => {
        state.currentColor = customInput.value;
        onAction?.('color', { color: customInput.value });
      };

      // Socket group grid toggles
      state.buttons.forEach(b => {
        if (!b.socketGroup) return;
        b.socketGroup.forEach(s => {
          const safeId = s.name.replace(/\./g, '_');
          const el = document.getElementById(`rm_grp_${safeId}`);
          if (!el) return;
          el.onclick = () => {
            const curOn = state.socketStates[s.name]?.on;
            state.socketStates[s.name] = { ...state.socketStates[s.name], on: !curOn };
            onAction?.('socket', { name: s.name, state: state.socketStates[s.name] });
            // Update button color immediately without full refresh
            const isOn = !curOn;
            el.style.background = isOn ? ACCENT : '#e8e8e8';
            el.style.color = isOn ? 'white' : '#666';
            el.style.borderColor = isOn ? ACCENT : 'transparent';
            // Also update the radial button color
            const radialCircle = state.circleEls[b.id];
            if (radialCircle) {
              const anyOn = b.socketGroup.some(m => state.socketStates[m.name]?.on);
              radialCircle.style.background = anyOn ? ACCENT : 'white';
              const icon = radialCircle.querySelector('i');
              if (icon) icon.style.color = anyOn ? 'white' : '#1a1a1a';
            }
          };
        });
      });

      // Socket toggles
      state.buttons.forEach(b => {
        if (!b.socket) return;
        const s = b.socket;
        const toggle = document.getElementById(`rm_toggle_${s.name}`);
        if (toggle) toggle.onclick = () => {
          const curOn = state.socketStates[s.name]?.on;
          state.socketStates[s.name] = { ...state.socketStates[s.name], on: !curOn };
          if (s.behavior === 'toggle_mesh') {
            // Direct mesh visibility toggle
            onAction?.('toggle_mesh', { meshName: s.name, visible: !curOn });
          } else {
            onAction?.('socket', { name:s.name, state:state.socketStates[s.name] });
          }
          refreshCard();
        };
        const dec = document.getElementById(`rm_dec_${s.name}`);
        const inc = document.getElementById(`rm_inc_${s.name}`);
        if (dec) dec.onclick = () => {
          state.socketStates[s.name].count = Math.max(0, (state.socketStates[s.name].count||0)-1);
          onAction?.('socket',{name:s.name,state:state.socketStates[s.name]});
          const el = document.getElementById(`rm_count_${s.name}`);
          if (el) el.textContent = state.socketStates[s.name].count;
        };
        if (inc) inc.onclick = () => {
          state.socketStates[s.name].count = Math.min(s.max||4, (state.socketStates[s.name].count||0)+1);
          onAction?.('socket',{name:s.name,state:state.socketStates[s.name]});
          const el = document.getElementById(`rm_count_${s.name}`);
          if (el) el.textContent = state.socketStates[s.name].count;
        };
        // Spacing controls
        const UNITS_MAP2 = { m:{factor:1}, ft:{factor:3.28084}, cm:{factor:100}, inch:{factor:39.3701} };
        const u = UNITS_MAP2[unitsRef.current] || UNITS_MAP2.ft;
        const STEP_SP = 0.1 / u.factor; // 0.1 display units in meters
        const spDec = document.getElementById(`rm_sp_dec_${s.name}`);
        const spInc = document.getElementById(`rm_sp_inc_${s.name}`);
        if (spDec) spDec.onclick = () => {
          state.socketStates[s.name].spacing = Math.max(0, parseFloat(((state.socketStates[s.name].spacing||0) - STEP_SP).toFixed(4)));
          onAction?.('socket',{name:s.name,state:state.socketStates[s.name]});
          const el = document.getElementById(`rm_sp_val_${s.name}`);
          if (el) el.textContent = (state.socketStates[s.name].spacing * u.factor).toFixed(1);
        };
        if (spInc) spInc.onclick = () => {
          state.socketStates[s.name].spacing = parseFloat(((state.socketStates[s.name].spacing||0) + STEP_SP).toFixed(4));
          onAction?.('socket',{name:s.name,state:state.socketStates[s.name]});
          const el = document.getElementById(`rm_sp_val_${s.name}`);
          if (el) el.textContent = (state.socketStates[s.name].spacing * u.factor).toFixed(1);
        };
        // Base height controls
        const STEP_BY = 0.1 / u.factor;
        const byDec = document.getElementById(`rm_by_dec_${s.name}`);
        const byInc = document.getElementById(`rm_by_inc_${s.name}`);
        if (byDec) byDec.onclick = () => {
          state.socketStates[s.name].baseY = parseFloat(((state.socketStates[s.name].baseY||0) - STEP_BY).toFixed(4));
          onAction?.('socket',{name:s.name,state:state.socketStates[s.name]});
          const el = document.getElementById(`rm_by_val_${s.name}`);
          if (el) el.textContent = (state.socketStates[s.name].baseY * u.factor).toFixed(1);
        };
        if (byInc) byInc.onclick = () => {
          state.socketStates[s.name].baseY = parseFloat(((state.socketStates[s.name].baseY||0) + STEP_BY).toFixed(4));
          onAction?.('socket',{name:s.name,state:state.socketStates[s.name]});
          const el = document.getElementById(`rm_by_val_${s.name}`);
          if (el) el.textContent = (state.socketStates[s.name].baseY * u.factor).toFixed(1);
        };
        // Positions slider
        const posSlider = document.getElementById(`rm_pos_${s.name}`);
        const setPos = (idx) => {
          state.socketStates[s.name] = { ...state.socketStates[s.name], positionIndex: idx };
          onAction?.('socket', { name: s.name, state: state.socketStates[s.name] });
          refreshCard();
        };
        if (posSlider) posSlider.oninput = () => setPos(parseInt(posSlider.value));
        const offBtn = document.getElementById(`rm_pos_off_${s.name}`);
        if (offBtn) offBtn.onclick = () => setPos(-1);
        (s.socketPositions||[]).forEach((p,i) => {
          const btn = document.getElementById(`rm_pos_${i}_${s.name}`);
          if (btn) btn.onclick = () => setPos(i);
        });
      });

      // Toggle group bindings
      state.buttons.forEach(b => {
        if (!b.socket || b.socket.behavior !== 'toggle_group') return;
        const s = b.socket;
        const safeId = s.name.replace(/[^a-zA-Z0-9]/g, '_');
        const el = document.getElementById('rm_tg_' + safeId);
        if (!el) return;
        el.onclick = () => {
          const cur = state.socketStates[s.name]?.activeIdx ?? 0;
          const next = cur === 0 ? 1 : 0;
          state.socketStates[s.name] = { activeIdx: next };
          onAction?.('toggle_group', { socketName: s.name, variants: s.variants, activeIdx: next });
          refreshCard();
        };
      });

      // Wall/column/door props bindings
      if (state.wallProps) {
        const wp = state.wallProps;
        const STEP_H = 0.1, STEP_T = 0.01;
        const hDec = document.getElementById('rm_h_dec');
        const hInc = document.getElementById('rm_h_inc');
        const tDec = document.getElementById('rm_t_dec');
        const tInc = document.getElementById('rm_t_inc');
        const glass = document.getElementById('rm_glass');
        const open  = document.getElementById('rm_open');
        const sqBtn = document.getElementById('rm_sq');
        const ciBtn = document.getElementById('rm_ci');
        const emit  = () => onAction?.('wallProps', { ...wp });
        if (hDec) hDec.onclick = () => { wp.height = Math.max(0.5, parseFloat((wp.height-STEP_H).toFixed(2))); emit(); refreshCard(); };
        if (hInc) hInc.onclick = () => { wp.height = parseFloat((wp.height+STEP_H).toFixed(2)); emit(); refreshCard(); };
        if (tDec) tDec.onclick = () => { wp.thickness = Math.max(0.05, parseFloat((wp.thickness-STEP_T).toFixed(3))); emit(); refreshCard(); };
        if (tInc) tInc.onclick = () => { wp.thickness = parseFloat((wp.thickness+STEP_T).toFixed(3)); emit(); refreshCard(); };
        if (glass) glass.oninput = () => {
          wp.glassRatio = parseFloat(glass.value);
          const lbl = document.getElementById('rm_glass_label');
          if (lbl) lbl.textContent = 'Glass — ' + Math.round(wp.glassRatio * 100) + '%';
          emit();
        };
        if (open) open.oninput = () => {
          wp.openAngle = parseFloat(open.value);
          const lbl = document.getElementById('rm_open_label');
          if (lbl) lbl.textContent = 'Open — ' + Math.round(wp.openAngle) + '°';
          emit();
        };
        const wDec = document.getElementById('rm_w_dec');
        const wInc = document.getElementById('rm_w_inc');
        const STEP_W = 0.05;
        if (wDec) wDec.onclick = () => { wp.width = wp.depth = Math.max(0.1, parseFloat(((wp.width||0.3)-STEP_W).toFixed(2))); emit(); refreshCard(); };
        if (wInc) wInc.onclick = () => { wp.width = wp.depth = parseFloat(((wp.width||0.3)+STEP_W).toFixed(2)); emit(); refreshCard(); };
        if (sqBtn) sqBtn.onclick = () => { wp.shape = 'square'; emit(); refreshCard(); };
        if (ciBtn) ciBtn.onclick = () => { wp.shape = 'circle'; emit(); refreshCard(); };
      }
    }

    // ── Build DOM ─────────────────────────────────────────
    // Shield: an invisible disc under the buttons, as big as the ring, so the gaps between the circles
    // don't let the pointer reach (hover or select) the objects behind the menu. Wheel still zooms the 3D view.
    const shield = document.createElement('div');
    shield.style.cssText = `position:absolute;left:0;top:0;width:0;height:0;transform:translate(-50%,-50%);
      border-radius:50%;background:transparent;z-index:0;cursor:default;`;
    shield.addEventListener('contextmenu', e => e.preventDefault());
    shield.addEventListener('wheel', e => {
      const cv = document.querySelector('canvas[data-design-canvas]');
      if (!cv) return;
      e.preventDefault();
      cv.dispatchEvent(new WheelEvent('wheel', e));
    }, { passive: false });
    root.appendChild(shield);
    state.shieldEl = shield;

    // Center card — z-index:10 so it's always above buttons
    const card = document.createElement('div');
    card.style.cssText = `position:absolute;left:0;top:0;transform:translate(-50%,-50%);
      background:white;border-radius:14px;padding:10px 14px 9px;
      box-shadow:0 4px 20px rgba(0,0,0,0.13);min-width:86px;
      display:flex;flex-direction:column;align-items:center;gap:5px;
      font-family:Figtree,sans-serif;cursor:default;z-index:10;
      opacity:0;transition:opacity 0.22s ease, transform 0.25s cubic-bezier(0.34,1.2,0.64,1);`;
    card.innerHTML = buildCardHTML(modelName, null, state.buttons, state.socketStates, state.currentColor, state.currentRotY, state.arrayState, unitsRef.current, null, stackable);
    root.appendChild(card);
    state.cardEl = card;

    // Buttons — z-index:1, below card
    state.buttons.forEach(b => {
      const el = document.createElement('div');
      el.style.cssText = `position:absolute;left:0;top:0;transform:translate(-50%,-50%);
        display:flex;flex-direction:column;align-items:center;gap:3px;
        cursor:pointer;opacity:0;z-index:1;transition:left 0s, top 0s;`;

      const circle = document.createElement('div');
      circle.style.cssText = `width:${b.size}px;height:${b.size}px;border-radius:50%;
        background:white;display:flex;align-items:center;justify-content:center;
        box-shadow:0 3px 12px rgba(0,0,0,0.10);transition:background 0.18s;`;

      const icon = document.createElement('i');
      icon.className = `ti ${b.icon}`;
      icon.style.cssText = `font-size:${Math.round(b.size*0.42)}px;color:#1a1a1a;transition:color 0.15s;`;
      circle.appendChild(icon);

      const label = document.createElement('span');
      label.textContent = b.label;
      label.style.cssText = `font-family:Figtree,sans-serif;font-weight:500;font-size:9px;color:#1a1a1a;white-space:nowrap;text-shadow:0 0 2px #fff,0 0 2px #fff,0 0 4px #fff,0 0 6px rgba(255,255,255,0.9),0 0 10px rgba(255,255,255,0.7);`;

      el.appendChild(circle);
      el.appendChild(label);
      root.appendChild(el);

      // Accessibility: menu item semantics + roving tabindex
      const isToggle = b.socket?.behavior === 'fixed';
      el.setAttribute('role', 'button');
      el.setAttribute('aria-label', b.label);
      el.tabIndex = -1;
      if (isToggle) el.setAttribute('aria-pressed', state.socketStates[b.socket.name]?.on ? 'true' : 'false');
      else if (b.hasProps) { el.setAttribute('aria-expanded', 'false'); }
      el.addEventListener('focus', () => { circle.style.outline = '2px solid #b48b31'; circle.style.outlineOffset = '2px'; });
      el.addEventListener('blur',  () => { circle.style.outline = 'none'; });

      state.btnEls[b.id]    = el;
      state.circleEls[b.id] = circle;

      // If fixed socket is already on, show active color immediately
      if (b.socket?.behavior === 'fixed' && state.socketStates[b.socket.name]?.on) {
        circle.style.background = ACCENT;
        const icon = circle.querySelector('i');
        if (icon) icon.style.color = 'white';
      }
      // If socket group has any on, show active color
      if (b.socketGroup) {
        const anyOn = b.socketGroup.some(s => state.socketStates[s.name]?.on);
        if (anyOn) {
          circle.style.background = ACCENT;
          const icon = circle.querySelector('i');
          if (icon) icon.style.color = 'white';
        }
      }

      circle.addEventListener('mouseenter', () => { circle.style.background='#f5f5f5'; applyHoverNudge(b.id); });
      circle.addEventListener('mouseleave', () => {
        const isFixedOn = b.socket?.behavior === 'fixed' && state.socketStates[b.socket.name]?.on;
        const isGroupOn = b.socketGroup?.some(s => state.socketStates[s.name]?.on);
        circle.style.background = (state.activeBtn===b.id || isFixedOn || isGroupOn) ? ACCENT : 'white';
        applyHoverNudge(null);
      });

      el.addEventListener('click', e => {
        e.stopPropagation();
        // Fixed socket — toggle directly on the button, no panel
        if (b.socket?.behavior === 'fixed') {
          const curOn = state.socketStates[b.socket.name]?.on;
          state.socketStates[b.socket.name] = { ...state.socketStates[b.socket.name], on: !curOn };
          onAction?.('socket', { name: b.socket.name, state: state.socketStates[b.socket.name] });
          const isOn = !curOn;
          circle.style.background = isOn ? ACCENT : 'white';
          const icon = circle.querySelector('i');
          if (icon) icon.style.color = isOn ? 'white' : '#1a1a1a';
          el.setAttribute('aria-pressed', isOn ? 'true' : 'false');
          state._announce?.(`${b.label} ${isOn ? 'on' : 'off'}`);
          popScale(circle);
          return;
        }
        if (!b.hasProps) {
          if (b.id === 'del')    { onAction?.('del'); triggerClose(); }
          else if (b.id === 'rotate') {
            state.currentRotY += Math.PI / 2; // 90°
            onAction?.('rotate', { rotY: state.currentRotY });
            state._announce?.('Rotated 90 degrees');
            popScale(circle);
          }
          else if (b.id === 'dup') { popScale(circle); onAction?.('dup'); state._announce?.('Duplicated'); }
          else if (b.id === 'graphic') { onAction?.('graphic'); triggerClose(); }
          return;
        }
        setActiveBtn(state.activeBtn===b.id ? null : b.id, circle);
      });
    });

    bindCardEvents();

    // ── Keyboard + screen-reader layer ────────────────────
    root.setAttribute('data-radial-menu', '');
    root.setAttribute('role', 'group');
    root.setAttribute('aria-label', `${modelName} options`);
    if (!document.getElementById('rm-focus-style')) {
      const st = document.createElement('style');
      st.id = 'rm-focus-style';
      st.textContent = '[data-radial-menu] [role=button]:focus-visible,[data-radial-menu] button:focus-visible,[data-radial-menu] input:focus-visible{outline:2px solid #b48b31;outline-offset:2px}';
      document.head.appendChild(st);
    }
    const live = document.createElement('div');
    live.setAttribute('role', 'status');
    live.setAttribute('aria-live', 'polite');
    live.style.cssText = 'position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;';
    root.appendChild(live);
    state._announce = msg => { live.textContent = ''; setTimeout(() => { live.textContent = msg; }, 30); };

    const CARD_LABELS = [
      [/^rm_arr_dec$/, 'Decrease count'], [/^rm_arr_inc$/, 'Increase count'],
      [/^rm_sp_dec/, 'Decrease spacing'],  [/^rm_sp_inc/, 'Increase spacing'],
      [/^rm_rot_left$/, 'Rotate left 45 degrees'], [/^rm_rot_right$/, 'Rotate right 45 degrees'],
      [/^rm_h_dec$/, 'Decrease height'], [/^rm_h_inc$/, 'Increase height'],
      [/^rm_t_dec$/, 'Decrease thickness'], [/^rm_t_inc$/, 'Increase thickness'],
      [/^rm_w_dec$/, 'Decrease width'], [/^rm_w_inc$/, 'Increase width'],
      [/^rm_sq$/, 'Square'], [/^rm_ci$/, 'Circle'],
      [/^rm_glass$/, 'Glass amount'], [/^rm_open$/, 'Open angle'],
      [/^rm_color_custom$/, 'Custom color'],
    ];
    function enhanceCard() {
      card.querySelectorAll('[id^="rm_"]').forEach(el => {
        let label = el.getAttribute('aria-label');
        if (!label) {
          const hit = CARD_LABELS.find(([re]) => re.test(el.id));
          if (hit) label = hit[1];
          else if (/^rm_color_[0-9a-fA-F]{3,6}$/.test(el.id)) label = 'Color #' + el.id.slice(9).toUpperCase();
          else if (/^rm_pos_\d+_/.test(el.id)) label = 'Position ' + (parseInt(el.id.split('_')[2], 10) + 1);
          else if (/^rm_pos_/.test(el.id) && el.tagName === 'INPUT') label = 'Position';
          else label = (el.getAttribute('title') || el.textContent || '').trim();
        }
        if (el.tagName === 'DIV' && typeof el.onclick === 'function') {
          el.setAttribute('role', 'button'); el.tabIndex = 0;
          if (label) el.setAttribute('aria-label', label);
        } else if (label && (el.tagName === 'INPUT' || (el.tagName === 'BUTTON' && el.textContent.trim().length <= 2))) {
          if (!el.getAttribute('aria-label')) el.setAttribute('aria-label', label);
        }
      });
    }
    // The card is rebuilt (innerHTML) after most actions, which drops keyboard focus.
    // Remember the focused control and put focus back on its replacement.
    card.addEventListener('focusin', e => { if (e.target.id) state._lastFocusId = e.target.id; });
    const cardObserver = new MutationObserver(() => {
      enhanceCard();
      if (state._kbd && state._lastFocusId && !root.contains(document.activeElement)) {
        const again = card.querySelector('#' + CSS.escape(state._lastFocusId));
        if (again) again.focus();
      }
    });
    cardObserver.observe(card, { childList: true, subtree: true });
    enhanceCard();

    function ringEls() { return state.buttons.map(b => state.btnEls[b.id]).filter(Boolean); }
    function focusRing(i) {
      const els = ringEls(); if (!els.length) return;
      const idx = ((i % els.length) + els.length) % els.length;
      els.forEach((e, k) => { e.tabIndex = k === idx ? 0 : -1; });
      els[idx].focus();
    }
    function cardFocusables() {
      return [...card.querySelectorAll('[tabindex="0"], button:not([disabled]), input:not([disabled])')];
    }
    if (ringEls()[0]) ringEls()[0].tabIndex = 0;

    root.addEventListener('pointerdown', () => { state._kbd = false; }, true);
    root.addEventListener('keydown', e => {
      state._kbd = true;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      const ring = ringEls();
      const onRing = ring.indexOf(t);
      if (e.key === 'Escape') {
        if (state.activeBtn) {
          // First Esc closes the open panel and returns to the ring; the next one closes the menu
          e.stopPropagation(); e.preventDefault();
          const prev = state.activeBtn;
          setActiveBtn(null, null);
          focusRing(Math.max(0, state.buttons.findIndex(b => b.id === prev)));
        }
        return;
      }
      if (e.key === 'Tab') {
        const list = [...ring.filter(x => x.tabIndex === 0), ...cardFocusables()];
        if (list.length) {
          e.preventDefault(); e.stopPropagation();
          const i = list.indexOf(t);
          const n = e.shiftKey ? (i <= 0 ? list.length - 1 : i - 1) : (i < 0 || i === list.length - 1 ? 0 : i + 1);
          list[n].focus();
        }
        return;
      }
      if (onRing >= 0) {
        if (e.key === 'ArrowRight' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); focusRing(onRing + 1); return; }
        if (e.key === 'ArrowLeft'  || e.key === 'ArrowUp')   { e.preventDefault(); e.stopPropagation(); focusRing(onRing - 1); return; }
        if (e.key === 'Home') { e.preventDefault(); e.stopPropagation(); focusRing(0); return; }
        if (e.key === 'End')  { e.preventDefault(); e.stopPropagation(); focusRing(ring.length - 1); return; }
        if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); t.click(); return; }
      } else if (t.tagName === 'DIV' && t.getAttribute('role') === 'button' && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault(); e.stopPropagation(); t.click(); return;
      }
      // Keep arrows, letters and Delete from reaching the viewport shortcuts
      if (e.key.length === 1 || e.key.startsWith('Arrow') || e.key === 'Delete' || e.key === 'Backspace') e.stopPropagation();
    });
    if (window.__radialKeyboard) {
      window.__radialKeyboard = false;
      state._kbd = true;
      requestAnimationFrame(() => focusRing(0));
    }

    // ── Open animation ────────────────────────────────────
    state.currentR = 0;
    state.targetR  = getRadius(null);
    root.dataset.ringR = String(Math.round(state.targetR + 38));   // idle ring + half a button + its label: Viewport keeps the ring clear of the model
    cancelAnimationFrame(state.radiusRaf);
    animateRadius();

    // Fade in card
    requestAnimationFrame(() => {
      card.style.opacity   = '1';
      card.style.transform = 'translate(-50%,-50%) scale(1)';
    });

    // Stagger buttons
    state.buttons.forEach((b, i) => {
      setTimeout(() => {
        const el = state.btnEls[b.id];
        if (el) el.style.opacity = '1';
      }, 60 + i*35);
    });

    // Enable smooth nudge transition after open animation completes
    const nudgeDelay = 60 + state.buttons.length * 35 + 80;
    setTimeout(() => {
      Object.values(state.btnEls).forEach(el => {
        if (el) el.style.transition = 'left 0.22s cubic-bezier(0.34,1.1,0.64,1), top 0.22s cubic-bezier(0.34,1.1,0.64,1)';
      });
      // Auto-open initialActiveBtn card
      if (initialActiveBtn) {
        const btn = state.buttons.find(b => b.id === initialActiveBtn);
        if (btn && btn.hasProps) {
          const circleEl = state.circleEls[initialActiveBtn];
          setActiveBtn(initialActiveBtn, circleEl);
        }
      }
    }, nudgeDelay);

    // ── Close animation ───────────────────────────────────
    function triggerClose() {
      if (state.closing) return;
      state.closing = true;

      // Fade out card
      card.style.transition = `opacity ${CFG.closeAnimDuration}ms ease, transform ${CFG.closeAnimDuration}ms cubic-bezier(0.4,0,1,1)`;
      card.style.opacity    = '0';
      card.style.transform  = 'translate(-50%,-50%) scale(0.7)';

      // Stagger fade out buttons
      state.buttons.forEach((b, i) => {
        const el = state.btnEls[b.id];
        if (!el) return;
        const delay = i * CFG.closeStagger;
        el.style.transition = `opacity ${CFG.closeAnimDuration}ms ease ${delay}ms, transform ${CFG.closeAnimDuration}ms cubic-bezier(0.4,0,1,1) ${delay}ms`;
        el.style.opacity    = '0';
        el.style.transform  = `translate(-50%,-50%) scale(${CFG.closeMinScale})`;
      });

      // Collapse radius
      state.targetR = 0;
      cancelAnimationFrame(state.radiusRaf);
      animateRadius();

      const total = CFG.closeAnimDuration + state.buttons.length * CFG.closeStagger;
      state.closeTimeout = setTimeout(() => onClose?.(), total);
    }

    // Expose triggerClose so parent can call it
    root._triggerClose = triggerClose;

    return () => {
      cancelAnimationFrame(state.radiusRaf);
      clearTimeout(state.closeTimeout);
      cardObserver.disconnect();
    };
  }, []);

  return (
    <div ref={el => { rootRef.current=el; if(wrapperRef) wrapperRef.current=el; }}
      style={{ position:'absolute', left:x, top:y, pointerEvents:'all', zIndex:5 }}
      onClick={e=>e.stopPropagation()} />
  );
}




















