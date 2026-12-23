import React, { useEffect, useRef, useState } from 'react';
import {
  MousePointer,
  Ruler,
  Pencil,
  Eye,
  EyeOff,
  Radio,
  Swords,
  Users,
  Map,
  MessageSquare,
  Dices,
  Settings,
  Square,
  Circle,
  Slash,
  Eraser,
  Flame,
  Undo2,
  Keyboard,
} from 'lucide-react';
import { useMapStore } from '../../stores/mapStore';
import { useIsGM, useSessionStore } from '../../stores/sessionStore';
import { useUndoStore } from '../../stores/undoStore';
import { useMap } from '../../hooks/useMap';
import { useToast } from '../shared/Toast';
import { ShortcutHelp } from './ShortcutHelp';
import { coveredFog, revealedFog } from '../../lib/fog';
import { hasModifier, isTypingTarget } from '../../lib/keyboard';
import { useChatStore } from '../../stores/chatStore';
import { DRAWING_COLOR_OPTIONS } from '../../types';
import { MAP_EFFECTS, STAMP_EMOJIS } from '../../lib/mapDecor';
import type { FogRegion } from '../../types';

export type ActivePanelTab =
  | 'initiative'
  | 'tokens'
  | 'maps'
  | 'chat'
  | 'dice'
  | 'settings'
  | null;

interface LeftToolbarProps {
  activePanel: ActivePanelTab;
  onSelectPanel: (panel: ActivePanelTab) => void;
  isMeasureMode?: boolean;
  onToggleMeasureMode?: (enabled: boolean) => void;
  isPingMode?: boolean;
  onTogglePingMode?: (enabled: boolean) => void;
}

const UNDO_KEYS = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.userAgent) ? '⌘Z' : 'Ctrl+Z';

const QUICK_EMOJIS = ['🔥', '💥', '⚔️', '🛡️', '💀', '🎯', '⭐', '🌲', '🏰', '💧', '⚡', '👑', '🎒', '🩸', '✨', '🐺', '🐉', '❤️'];

export const LeftToolbar: React.FC<LeftToolbarProps> = ({
  activePanel,
  onSelectPanel,
  isMeasureMode = false,
  onToggleMeasureMode,
  isPingMode = false,
  onTogglePingMode,
}) => {
  const isGM = useIsGM();
  // The chat panel clears the count while it is open.
  const unreadChat = useChatStore((state) => (activePanel === 'chat' ? 0 : state.unreadCount));
  const drawingTool = useMapStore((state) => state.drawingTool);
  const setDrawingTool = useMapStore((state) => state.setDrawingTool);
  const drawingColor = useMapStore((state) => state.drawingColor);
  const setDrawingColor = useMapStore((state) => state.setDrawingColor);
  const drawingStrokeWidth = useMapStore((state) => state.drawingStrokeWidth);
  const setDrawingStrokeWidth = useMapStore((state) => state.setDrawingStrokeWidth);
  const drawingEmoji = useMapStore((state) => state.drawingEmoji);
  const setDrawingEmoji = useMapStore((state) => state.setDrawingEmoji);

  const activeMap = useMapStore((state) => state.activeMap);
  const fogToolMode = useMapStore((state) => state.fogToolMode);
  const setFogToolMode = useMapStore((state) => state.setFogToolMode);
  const fogBrushSize = useMapStore((state) => state.fogBrushSize);
  const setFogBrushSize = useMapStore((state) => state.setFogBrushSize);
  const fogToolShape = useMapStore((state) => state.fogToolShape);
  const setFogToolShape = useMapStore((state) => state.setFogToolShape);
  const measureShape = useMapStore((state) => state.measureShape);
  const setMeasureShape = useMapStore((state) => state.setMeasureShape);

  const effectPaintMode = useMapStore((state) => state.effectPaintMode);
  const setEffectPaintMode = useMapStore((state) => state.setEffectPaintMode);
  const effectType = useMapStore((state) => state.effectType);
  const setEffectType = useMapStore((state) => state.setEffectType);

  const { showToast } = useToast();
  const { updateFogData, updateEffectData, updateMapSettings } = useMap();
  const undoCount = useUndoStore((state) => state.entries.length);
  const undoLabel = useUndoStore((state) => state.entries[state.entries.length - 1]?.label);
  const undo = useUndoStore((state) => state.undo);
  const pushUndo = useUndoStore((state) => state.push);
  const clearUndo = useUndoStore((state) => state.clear);

  const canDraw = useSessionStore((state) => isGM || state.session?.allowPlayersDrawings !== false);
  const isFogDisabledOnMap = !activeMap?.fogEnabled;

  type ToolMenu = 'measure' | 'draw' | 'fog' | 'effects';
  const [openMenu, setOpenMenu] = useState<ToolMenu | null>(null);
  const [showFullEmojiGrid, setShowFullEmojiGrid] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  const closeMenu = () => setOpenMenu(null);

  const isDrawActive = Boolean(drawingTool);
  const isFogActive = Boolean(fogToolMode);
  const isEffectActive = isGM && effectPaintMode;
  const isSelectActive = !isDrawActive && !isFogActive && !isEffectActive && !isMeasureMode && !isPingMode;

  /** Put every tool down, then pick up the one given. Only one is ever in hand. */
  const pickUp = (tool: ToolMenu | 'ping' | null) => {
    onToggleMeasureMode?.(tool === 'measure');
    onTogglePingMode?.(tool === 'ping');
    setDrawingTool(tool === 'draw' ? 'free' : null);
    setFogToolMode(tool === 'fog' ? 'reveal' : null);
    setEffectPaintMode(tool === 'effects');
    setOpenMenu(tool === 'ping' ? null : tool);
  };

  const handleSelectPointer = () => pickUp(null);
  const handleToggleMeasure = () => pickUp(isMeasureMode ? null : 'measure');
  const handleTogglePing = () => pickUp(isPingMode ? null : 'ping');
  // With its menu closed, the button of a tool in use brings the menu back.
  const handleToggleDraw = () => {
    if (!canDraw) return;
    if (isDrawActive && openMenu !== 'draw') setOpenMenu('draw');
    else pickUp(isDrawActive ? null : 'draw');
  };
  const handleToggleFog = () => {
    if (!isGM || isFogDisabledOnMap) return;
    if (isFogActive && openMenu !== 'fog') setOpenMenu('fog');
    else pickUp(isFogActive ? null : 'fog');
  };
  const handleToggleEffects = () => {
    if (!isGM || !activeMap) return;
    if (isEffectActive && openMenu !== 'effects') setOpenMenu('effects');
    else pickUp(isEffectActive ? null : 'effects');
    if (!isEffectActive && !activeMap.effectsEnabled) {
      void updateMapSettings(activeMap.id, { effectsEnabled: true }).then((result) => {
        if (!result.success) showToast(result.error || 'Unable to turn effects on for this map', 'error');
      });
    }
  };

  const handleSetFog = async (next: FogRegion[], label: string) => {
    if (!activeMap) return;
    const { id, fogData: before } = activeMap;
    const result = await updateFogData(id, next);
    if (!result.success) {
      showToast(result.error || 'Unable to change the fog', 'error');
      return;
    }
    pushUndo({ label, run: () => updateFogData(id, before) });
  };

  const handleClearEffects = async () => {
    if (!activeMap || activeMap.effectData.length === 0) return;
    const { id, effectData: before } = activeMap;
    const result = await updateEffectData(id, []);
    if (!result.success) {
      showToast(result.error || 'Unable to clear the effects', 'error');
      return;
    }
    pushUndo({ label: 'clearing effects', run: () => updateEffectData(id, before) });
  };

  const handleUndo = async () => {
    const result = await undo();
    if (!result) return;
    if (result.success) showToast(`Undid ${result.label}`, 'info');
    else showToast(result.error || `Unable to undo ${result.label}`, 'error');
  };

  // What a player did as GM is not theirs to undo once they have handed it over.
  useEffect(() => clearUndo, [isGM, clearUndo]);
  // Fog and effects are the GM's tools; put them down with the role.
  useEffect(() => {
    if (isGM) return;
    setFogToolMode(null);
    setEffectPaintMode(false);
    setOpenMenu((menu) => (menu === 'fog' || menu === 'effects' ? null : menu));
  }, [isGM, setFogToolMode, setEffectPaintMode]);

  const togglePanel = (panel: ActivePanelTab) => {
    if (activePanel === panel) {
      onSelectPanel(null);
    } else {
      onSelectPanel(panel);
    }
  };

  const keyHandler = useRef<(event: KeyboardEvent) => void>(() => undefined);
  keyHandler.current = (event) => {
    if (event.defaultPrevented || event.repeat || isTypingTarget(event.target)) return;
    if (event.key.toLowerCase() === 'z' && (event.metaKey || event.ctrlKey) && !event.shiftKey && !event.altKey) {
      event.preventDefault();
      void handleUndo();
      return;
    }
    if (hasModifier(event)) return;
    if (event.key === 'Escape') {
      if (showHelp) setShowHelp(false);
      else if (!isSelectActive || openMenu) pickUp(null);
      return;
    }
    if (event.key === '?') {
      setShowHelp((open) => !open);
      return;
    }
    const actions: Record<string, () => void> = {
      v: handleSelectPointer,
      r: handleToggleMeasure,
      d: handleToggleDraw,
      e: () => {
        if (!canDraw) return;
        pickUp('draw');
        setDrawingTool('eraser');
      },
      f: handleToggleFog,
      x: handleToggleEffects,
      p: handleTogglePing,
      i: () => togglePanel('initiative'),
      t: () => togglePanel('tokens'),
      m: () => isGM && togglePanel('maps'),
      c: () => togglePanel('chat'),
      g: () => togglePanel('dice'),
    };
    const action = actions[event.key.toLowerCase()];
    if (!action) return;
    // Otherwise the letter is typed into whatever the panel focuses.
    event.preventDefault();
    action();
  };
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => keyHandler.current(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  return (
    <>
    <div className="no-scrollbar absolute left-3 top-14 z-30 flex max-h-[calc(100%-10.5rem)] flex-col items-center gap-3 overflow-y-auto py-2 px-1.5 rounded-3xl border border-white/15 bg-slate-950/50 backdrop-blur-2xl shadow-2xl">
      {/* Top Group: Canvas Interaction Tools */}
      <div className="flex flex-col items-center gap-1.5 border-b border-slate-800/80 pb-2.5">
        <button
          onClick={handleSelectPointer}
          title="Select and move tokens (V)" aria-label="Select and move tokens" aria-pressed={isSelectActive}
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
            isSelectActive
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
          }`}
        >
          <MousePointer className="h-4 w-4" />
        </button>

        {/* Ruler Button & Measure Options Popover */}
        <div className="relative">
          <button
            onClick={handleToggleMeasure}
            title="Measure (R)" aria-label="Measure" aria-pressed={isMeasureMode}
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
              isMeasureMode
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
            }`}
          >
            <Ruler className="h-4 w-4" />
          </button>
        </div>

        {/* Pencil Button & Drawing Popover Menu */}
        {canDraw && (
        <div className="relative">
          <button
            onClick={handleToggleDraw}
            title="Draw (D)" aria-label="Draw" aria-pressed={isDrawActive}
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
              isDrawActive
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
            }`}
          >
            <Pencil className="h-4 w-4" />
          </button>
        </div>
        )}

        {isGM && (
          <div className="relative">
            <button
              onClick={handleToggleFog}
              disabled={isFogDisabledOnMap}
              title={
                isFogDisabledOnMap
                  ? 'Fog of war is off for this map. Turn it on in the map’s settings.'
                  : 'Fog of war (F)'
              }
              aria-label="Fog of war"
              aria-pressed={isFogActive}
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
                isFogDisabledOnMap
                  ? 'opacity-40 cursor-not-allowed text-slate-600 bg-slate-900/40 border border-slate-800/40'
                  : isFogActive
                    ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
              }`}
            >
              <Eye className="h-4 w-4" />
            </button>
          </div>
        )}

        {isGM && (
          <div className="relative">
            <button
              onClick={handleToggleEffects}
              disabled={!activeMap}
              title="Paint effects (X)"
              aria-label="Paint effects"
              aria-pressed={isEffectActive}
              className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 disabled:cursor-not-allowed disabled:opacity-40 ${
                isEffectActive
                  ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                  : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
              }`}
            >
              <Flame className="h-4 w-4" />
            </button>

          </div>
        )}

        <button
          onClick={handleTogglePing}
          title="Ping a spot (P)" aria-label="Ping a spot" aria-pressed={isPingMode}
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
            isPingMode
              ? 'bg-rose-600 text-white shadow-lg shadow-rose-500/30'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
          }`}
        >
          <Radio className="h-4 w-4" />
        </button>

        <button
          onClick={() => void handleUndo()}
          disabled={undoCount === 0}
          title={undoLabel ? `Undo ${undoLabel} (${UNDO_KEYS})` : 'Nothing to undo'}
          aria-label={undoLabel ? `Undo ${undoLabel}` : 'Undo'}
          className="flex h-9 w-9 items-center justify-center rounded-xl text-slate-400 transition-all hover:bg-slate-800/80 hover:text-slate-200 active:scale-90 disabled:cursor-default disabled:opacity-30 disabled:hover:bg-transparent"
        >
          <Undo2 className="h-4 w-4" />
        </button>
      </div>

      {/* Bottom Group: Side Panel Drawer Selectors */}
      <div className="flex flex-col items-center gap-1.5">
        <button
          onClick={() => togglePanel('initiative')}
          title="Combat & Initiative Tracker"
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
            activePanel === 'initiative'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
          }`}
        >
          <Swords className="h-4 w-4" />
        </button>

        <button
          onClick={() => togglePanel('tokens')}
          title="Players & Token Hub"
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
            activePanel === 'tokens'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
          }`}
        >
          <Users className="h-4 w-4" />
        </button>

        {isGM && (
          <button
            onClick={() => togglePanel('maps')}
            title="Maps & GM Asset Library"
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
              activePanel === 'maps'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
            }`}
          >
            <Map className="h-4 w-4" />
          </button>
        )}

        <button
          onClick={() => togglePanel('chat')}
          title={unreadChat > 0 ? `Chat Log (${unreadChat} unread)` : 'Chat Log'}
          aria-label={unreadChat > 0 ? `Chat log, ${unreadChat} unread` : 'Chat log'}
          className={`relative flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
            activePanel === 'chat'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
          }`}
        >
          <MessageSquare className="h-4 w-4" />
          {unreadChat > 0 && (
            <span
              key={unreadChat}
              aria-hidden="true"
              className="absolute -right-1 -top-1 flex h-4 min-w-[1rem] items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-bold leading-none text-white shadow-md shadow-rose-500/40 animate-badge-pop"
            >
              {unreadChat > 9 ? '9+' : unreadChat}
            </span>
          )}
        </button>

        <button
          onClick={() => togglePanel('dice')}
          title="Dice Roller"
          className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
            activePanel === 'dice'
              ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
              : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
          }`}
        >
          <Dices className="h-4 w-4" />
        </button>

        {isGM && (
          <button
            onClick={() => togglePanel('settings')}
            title="GM Tabletop Settings"
            className={`flex h-9 w-9 items-center justify-center rounded-xl transition-all active:scale-90 ${
              activePanel === 'settings'
                ? 'bg-blue-600 text-white shadow-lg shadow-blue-500/30'
                : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
            }`}
          >
            <Settings className="h-4 w-4" />
          </button>
        )}

        <button
          onClick={() => setShowHelp(true)}
          title="Keyboard shortcuts (?)"
          aria-label="Keyboard shortcuts"
          className="hidden h-9 w-9 items-center justify-center rounded-xl text-slate-500 transition-all hover:bg-slate-800/80 hover:text-slate-200 active:scale-90 [@media(hover:hover)]:flex"
        >
          <Keyboard className="h-4 w-4" />
        </button>
      </div>
    </div>
    {/* Tool options sit beside the bar, which scrolls on short screens. */}
      {openMenu === 'measure' && (
        <div className="absolute left-[4.5rem] top-14 z-50 max-h-[calc(100%-4.5rem)] overflow-y-auto w-64 rounded-3xl border border-white/15 bg-slate-950/85 p-4 shadow-2xl backdrop-blur-2xl text-slate-100 animate-pop-in">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Measuring Tool
            </span>
            <button
              onClick={closeMenu}
              className="text-[11px] text-slate-500 hover:text-slate-300"
            >
              Close
            </button>
          </div>

          <div className="mt-3 flex flex-col gap-1.5">
            <button
              onClick={() => setMeasureShape('line')}
              className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-all ${
                measureShape === 'line'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Slash className="h-4 w-4" /> Straight Line
              </span>
              {measureShape === 'line' && <span className="text-[10px] font-bold">Active</span>}
            </button>

            <button
              onClick={() => setMeasureShape('radius')}
              className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-all ${
                measureShape === 'radius'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Circle className="h-4 w-4" /> Radius / AoE Circle
              </span>
              {measureShape === 'radius' && <span className="text-[10px] font-bold">Active</span>}
            </button>

            <button
              onClick={() => setMeasureShape('cone')}
              className={`flex items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition-all ${
                measureShape === 'cone'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'bg-slate-900/60 text-slate-300 hover:bg-slate-800 border border-slate-800'
              }`}
            >
              <span className="flex items-center gap-2">
                <Square className="h-4 w-4 rotate-45 transform" /> Cone Angle (60°)
              </span>
              {measureShape === 'cone' && <span className="text-[10px] font-bold">Active</span>}
            </button>
          </div>
        </div>
      )}
      {openMenu === 'draw' && (
        <div className="absolute left-[4.5rem] top-14 z-50 max-h-[calc(100%-4.5rem)] overflow-y-auto w-72 rounded-3xl border border-white/15 bg-slate-950/85 p-4 shadow-2xl backdrop-blur-2xl text-slate-100 animate-pop-in">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Drawing Tool
            </span>
            <button
              onClick={closeMenu}
              className="text-[11px] text-slate-500 hover:text-slate-300"
            >
              Close
            </button>
          </div>

          {/* Shape & Emoji Tool Selectors */}
          <div className="mt-2.5 flex items-center justify-between gap-1.5 rounded-xl border border-slate-800 bg-slate-900/60 p-1">
            <button
              onClick={() => setDrawingTool('free')}
              title="Freehand Pencil"
              className={`flex flex-1 items-center justify-center rounded-lg py-1.5 text-xs transition-all ${
                drawingTool === 'free'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>

            <button
              onClick={() => setDrawingTool('line')}
              title="Straight Line"
              className={`flex flex-1 items-center justify-center rounded-lg py-1.5 text-xs transition-all ${
                drawingTool === 'line'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Slash className="h-3.5 w-3.5" />
            </button>

            <button
              onClick={() => setDrawingTool('square')}
              title="Rectangle / Square"
              className={`flex flex-1 items-center justify-center rounded-lg py-1.5 text-xs transition-all ${
                drawingTool === 'square'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Square className="h-3.5 w-3.5" />
            </button>

            <button
              onClick={() => setDrawingTool('circle')}
              title="Circle"
              className={`flex flex-1 items-center justify-center rounded-lg py-1.5 text-xs transition-all ${
                drawingTool === 'circle'
                  ? 'bg-blue-600 text-white shadow-md'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Circle className="h-3.5 w-3.5" />
            </button>

            <button
              onClick={() => setDrawingTool('eraser')}
              title="Eraser"
              className={`flex flex-1 items-center justify-center rounded-lg py-1.5 text-xs transition-all ${
                drawingTool === 'eraser'
                  ? 'bg-rose-600 text-white shadow-md'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <Eraser className="h-3.5 w-3.5" />
            </button>

            <button
              onClick={() => setDrawingTool('emoji')}
              title="Emoji Stamp Tool"
              className={`flex flex-1 items-center justify-center rounded-lg py-1.5 text-xs transition-all ${
                drawingTool === 'emoji'
                  ? 'bg-amber-600 text-white shadow-md'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <span className="text-sm leading-none">{drawingEmoji || '🔥'}</span>
            </button>
          </div>

          {/* Emoji Picker Grid when Emoji Stamp tool active */}
          {drawingTool === 'emoji' ? (
            <div className="mt-3 rounded-xl border border-amber-500/30 bg-slate-900/90 p-2 text-xs">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-800">
                <span className="text-[10px] font-bold text-amber-300 uppercase">
                  Select Emoji Stamp
                </span>
                <button
                  onClick={() => setShowFullEmojiGrid((prev) => !prev)}
                  className="text-[10px] text-blue-400 hover:text-blue-300"
                >
                  {showFullEmojiGrid ? 'Quick View' : 'More...'}
                </button>
              </div>

              <div className="mt-2 max-h-36 overflow-y-auto grid grid-cols-6 gap-1.5 text-center">
                {(showFullEmojiGrid ? STAMP_EMOJIS : QUICK_EMOJIS).map((emoji, idx) => (
                  <button
                    key={`${emoji}-${idx}`}
                    onClick={() => {
                      setDrawingEmoji(emoji);
                      setDrawingTool('emoji');
                    }}
                    className={`rounded-lg py-1 text-base transition-transform hover:scale-125 ${
                      drawingEmoji === emoji
                        ? 'bg-amber-500/30 ring-2 ring-amber-400'
                        : 'hover:bg-slate-800'
                    }`}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            <>
              {/* Color Palette Dots */}
              <div className="mt-3 flex items-center justify-between px-1">
                {DRAWING_COLOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.value}
                    onClick={() => setDrawingColor(opt.value)}
                    title={opt.label}
                    className={`h-5 w-5 rounded-full transition-transform ${
                      drawingColor === opt.value
                        ? 'scale-125 ring-2 ring-blue-500 ring-offset-2 ring-offset-slate-950'
                        : 'hover:scale-110 opacity-80 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: opt.value }}
                  />
                ))}
              </div>

              {/* Weight Slider */}
              <div className="mt-3.5 flex items-center justify-between px-1 text-xs text-slate-300">
                <span className="text-[11px] font-medium text-slate-400">Weight</span>
                <input
                  type="range"
                  min="1"
                  max="20"
                  value={drawingStrokeWidth}
                  onChange={(e) => setDrawingStrokeWidth(parseInt(e.target.value, 10))}
                  className="mx-3 flex-1 h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                />
                <span className="font-mono text-xs text-slate-200">{drawingStrokeWidth}</span>
              </div>
            </>
          )}
        </div>
      )}
      {openMenu === 'fog' && !isFogDisabledOnMap && (
        <div className="absolute left-[4.5rem] top-14 z-50 max-h-[calc(100%-4.5rem)] overflow-y-auto w-72 rounded-3xl border border-white/15 bg-slate-950/85 p-4 shadow-2xl backdrop-blur-2xl text-slate-100 animate-pop-in">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">
              Fog of War Options
            </span>
            <button
              onClick={closeMenu}
              className="text-[11px] text-slate-500 hover:text-slate-300"
            >
              Close
            </button>
          </div>

          {/* Requirement 1: Add vs Remove Toggle */}
          <div className="mt-2.5">
            <span className="text-[10px] font-semibold text-slate-400 uppercase block mb-1">
              Action Mode
            </span>
            <div className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-800 bg-slate-900/60 p-1">
              <button
                onClick={() => setFogToolMode('reveal')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all ${
                  fogToolMode === 'reveal'
                    ? 'bg-emerald-600 text-white shadow-md'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <Eye className="h-3.5 w-3.5" /> Remove Fog
              </button>
              <button
                onClick={() => setFogToolMode('hide')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all ${
                  fogToolMode === 'hide'
                    ? 'bg-rose-600 text-white shadow-md'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <EyeOff className="h-3.5 w-3.5" /> Add Fog
              </button>
            </div>
          </div>

          {/* Requirement 2 & 3: Tool Shape Selector */}
          <div className="mt-3">
            <span className="text-[10px] font-semibold text-slate-400 uppercase block mb-1">
              Tool Shape
            </span>
            <div className="flex items-center justify-between gap-1.5 rounded-xl border border-slate-800 bg-slate-900/60 p-1">
              <button
                onClick={() => setFogToolShape('brush')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all ${
                  fogToolShape === 'brush'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <Pencil className="h-3.5 w-3.5" /> Freehand Brush
              </button>
              <button
                onClick={() => setFogToolShape('rectangle')}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-all ${
                  fogToolShape === 'rectangle'
                    ? 'bg-blue-600 text-white shadow-md'
                    : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
                }`}
              >
                <Square className="h-3.5 w-3.5" /> Drag Rectangle
              </button>
            </div>
          </div>

          {/* Requirement 2: Adjustable Brush Size Slider */}
          {fogToolShape === 'brush' && (
            <div className="mt-3">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-semibold text-slate-400 uppercase">
                  Brush Size
                </span>
                <span className="font-mono text-xs text-slate-200">
                  {typeof fogBrushSize === 'number' ? fogBrushSize : fogBrushSize === 'small' ? 30 : fogBrushSize === 'medium' ? 60 : 120}px
                </span>
              </div>
              <div className="mt-1 flex items-center">
                <input
                  type="range"
                  min={10}
                  max={200}
                  step={5}
                  value={typeof fogBrushSize === 'number' ? fogBrushSize : fogBrushSize === 'small' ? 30 : fogBrushSize === 'medium' ? 60 : 120}
                  onChange={(e) => setFogBrushSize(parseInt(e.target.value, 10))}
                  className="w-full h-1.5 bg-slate-800 rounded-lg appearance-none cursor-pointer accent-blue-500"
                />
              </div>
            </div>
          )}

          <div className="mt-3 flex gap-1.5 border-t border-slate-800 pt-3">
            <button
              onClick={() => activeMap && void handleSetFog(revealedFog(activeMap), 'revealing the map')}
              className="flex-1 rounded-lg border border-slate-700 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Reveal all
            </button>
            <button
              onClick={() => activeMap && void handleSetFog(coveredFog(activeMap), 'covering the map')}
              className="flex-1 rounded-lg border border-slate-700 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800"
            >
              Cover all
            </button>
          </div>
        </div>
      )}
      {openMenu === 'effects' && activeMap && (
        <div className="absolute left-[4.5rem] top-14 z-50 max-h-[calc(100%-4.5rem)] overflow-y-auto w-64 rounded-3xl border border-white/15 bg-slate-950/85 p-4 shadow-2xl backdrop-blur-2xl text-slate-100 animate-pop-in">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2">
            <span className="text-[10px] font-bold tracking-wider uppercase text-slate-400">Effects</span>
            <button onClick={closeMenu} className="text-[11px] text-slate-500 hover:text-slate-300">
              Close
            </button>
          </div>
          <div className="mt-2.5 grid grid-cols-3 gap-1.5">
            {MAP_EFFECTS.map((effect) => (
              <button
                key={effect.type}
                onClick={() => setEffectType(effect.type)}
                aria-pressed={effectType === effect.type}
                className={`flex flex-col items-center gap-0.5 rounded-xl border py-2 text-[11px] transition-colors ${
                  effectType === effect.type
                    ? 'border-blue-500 bg-blue-600/30 text-white'
                    : 'border-slate-800 bg-slate-900/60 text-slate-300 hover:bg-slate-800'
                }`}
              >
                <span className="text-lg leading-none">{effect.glyph}</span>
                {effect.label}
              </button>
            ))}
          </div>
          <p className="mt-2.5 text-[11px] text-slate-400">
            Drag to paint squares. Start on a square of the same kind to clear it.
          </p>
          <button
            onClick={() => void handleClearEffects()}
            disabled={activeMap.effectData.length === 0}
            className="mt-2 w-full rounded-lg border border-slate-700 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 disabled:opacity-40"
          >
            Clear all effects
          </button>
        </div>
      )}
    {showHelp && <ShortcutHelp isGM={isGM} onClose={() => setShowHelp(false)} />}
    </>
  );
};
