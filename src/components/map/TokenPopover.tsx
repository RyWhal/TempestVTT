import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  X,
  Zap,
  Eye,
  EyeOff,
  Trash2,
  Plus,
  Tag,
  Copy,
} from 'lucide-react';
import { useMapStore } from '../../stores/mapStore';
import { getTokenPixelSize } from '../../lib/tokenSizing';
import { useIsGM, useSessionStore } from '../../stores/sessionStore';
import { useCharacters } from '../../hooks/useCharacters';
import { useNPCs } from '../../hooks/useNPCs';
import { useInitiative } from '../../hooks/useInitiative';
import type { TokenSize } from '../../types';
import { parseNPCHp, formatNPCHp, readHpEntry } from '../../lib/npcHp';
import { CONDITION_PRESETS, MAX_CONDITIONS, MAX_CONDITION_LENGTH, conditionGlyph } from '../../lib/conditions';
import { useSetTokenConditions } from '../../hooks/useTokenConditions';
import { placeCard } from './cardPlacement';
import { enqueueWrite } from '../../lib/writeQueue';
import { useToast } from '../shared/Toast';

const SIZE_OPTIONS: TokenSize[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

const STATUS_RING_OPTIONS = [
  { label: 'None', color: null },
  { label: 'Red (Hostile)', color: '#ef4444' },
  { label: 'Green (Ally)', color: '#22c55e' },
  { label: 'Blue (Invested)', color: '#3b82f6' },
  { label: 'Amber (Focus)', color: '#f59e0b' },
  { label: 'Purple (Radiant)', color: '#8b5cf6' },
];

export const TokenPopover: React.FC = () => {
  const id = useMapStore((state) => state.selectedTokenId);
  const type = useMapStore((state) => state.selectedTokenType);
  return id && type ? <TokenPopoverContent key={`${type}:${id}`} /> : null;
};

const TokenPopoverContent: React.FC = () => {
  const { showToast } = useToast();
  const isGM = useIsGM();
  const currentUser = useSessionStore((state) => state.currentUser);
  const session = useSessionStore((state) => state.session);
  const enableInitiativePhase = Boolean(session?.enableInitiativePhase);

  const selectedTokenId = useMapStore((state) => state.selectedTokenId);
  const selectedTokenType = useMapStore((state) => state.selectedTokenType);
  const clearSelection = useMapStore((state) => state.clearSelection);

  const characters = useMapStore((state) => state.characters);
  const npcInstances = useMapStore((state) => state.npcInstances);

  const activeMap = useMapStore((state) => state.activeMap);
  const tokenPositionsByMap = useMapStore((state) => state.tokenPositionsByMap);
  const viewportScale = useMapStore((state) => state.viewportScale);
  const viewportX = useMapStore((state) => state.viewportX);
  const viewportY = useMapStore((state) => state.viewportY);
  const stageWidth = useMapStore((state) => state.stageWidth);
  const stageHeight = useMapStore((state) => state.stageHeight);

  const { updateCharacterDetails, removeCharacterFromMap } = useCharacters();
  const { updateNPCInstanceDetails, removeNPCFromMap, duplicateNPC } = useNPCs();
  const { entries, setPhaseForParticipant } = useInitiative();

  const setTokenConditions = useSetTokenConditions();
  const selectToken = useMapStore((state) => state.selectToken);

  const [customTagInput, setCustomTagInput] = useState('');
  const [showConditionsMenu, setShowConditionsMenu] = useState(false);

  // The card's own size decides whether it fits above the token.
  const cardRef = useRef<HTMLDivElement>(null);
  const [cardSize, setCardSize] = useState({ width: 288, height: 0 });
  useLayoutEffect(() => {
    const card = cardRef.current;
    if (!card) return;
    const next = { width: card.offsetWidth || 288, height: card.offsetHeight };
    if (next.width !== cardSize.width || next.height !== cardSize.height) setCardSize(next);
  });

  if (!selectedTokenId || !selectedTokenType) {
    return null;
  }

  let tokenName = '';
  let tokenSize: TokenSize = 'medium';
  let isVisible = true;
  let posX = 0;
  let posY = 0;
  let rawNotes = '';
  let isMyPC = false;
  let statusRingColor: string | null = null;
  let conditions: string[] = [];

  if (selectedTokenType === 'character') {
    const char = characters.find((c) => c.id === selectedTokenId);
    if (!char) return null;
    tokenName = char.name;
    tokenSize = char.size;
    // PCs are placed per map; prefer this map's placement over the base position.
    const placement = activeMap ? tokenPositionsByMap[activeMap.id]?.characters[char.id] : undefined;
    posX = placement?.x ?? char.positionX;
    posY = placement?.y ?? char.positionY;
    rawNotes = char.notes || '';
    statusRingColor = char.statusRingColor ?? null;
    conditions = char.conditions ?? [];
    isMyPC = Boolean(!char.claimedByUsername || char.claimedByUsername === currentUser?.username);
  } else {
    const npc = npcInstances.find((n) => n.id === selectedTokenId);
    if (!npc) return null;
    tokenName = npc.displayName || 'NPC';
    tokenSize = npc.size || 'medium';
    isVisible = npc.isVisible;
    posX = npc.positionX;
    posY = npc.positionY;
    rawNotes = npc.notes || '';
    statusRingColor = npc.statusRingColor ?? null;
    conditions = npc.conditions ?? [];
  }

  const hpState = parseNPCHp(rawNotes, 30);
  const isNpc = selectedTokenType === 'npc';
  // Players may do what the GM's table settings allow.
  const canRename = isGM || (isNpc
    ? Boolean(session?.allowPlayersRenameNpcs)
    : isMyPC && session?.allowPlayersRenamePcs !== false);
  const canResize = isGM || (isNpc ? Boolean(session?.allowPlayersMoveNpcs) : isMyPC);
  const canSeeHp = isGM || isMyPC; // Players see HP on own PC; GMs see HP on everything. Players CANNOT see HP on NPCs!
  const canEditHp = isGM || isMyPC;
  const canSeePhase = enableInitiativePhase && (isGM || isMyPC);

  // Sync active initiative phase
  const existingInitiativeEntry = entries.find(
    (e) =>
      (selectedTokenType === 'character' && e.sourceType === 'player' && e.sourceId === selectedTokenId) ||
      (selectedTokenType === 'npc' && e.sourceType === 'npc' && e.sourceId === selectedTokenId)
  );
  // Neither button is lit until this token is actually in the order.
  const currentPhase = existingInitiativeEntry?.phase;

  const tokenPixelSize = getTokenPixelSize({
    gridCellSize: activeMap?.gridCellSize ?? 0,
    tokenSizeOverrideEnabled: activeMap?.tokenSizeOverrideEnabled ?? false,
    mediumTokenSizePx: activeMap?.mediumTokenSizePx ?? null,
    size: tokenSize,
  });
  const position = placeCard(
    { left: viewportX + posX * viewportScale, top: viewportY + posY * viewportScale, size: tokenPixelSize * viewportScale },
    cardSize,
    { width: stageWidth, height: stageHeight }
  );

  const report = (result: { success: boolean; error?: string } | undefined, fallback: string) => {
    if (result && !result.success) showToast(result.error || fallback, 'error');
    return Boolean(result?.success);
  };

  const saveHp = (edit: (hp: ReturnType<typeof parseNPCHp>) => { hp: number; maxHp: number }) =>
    enqueueWrite(`hp:${selectedTokenType}:${selectedTokenId}`, async () => {
      const state = useMapStore.getState();
      const token = selectedTokenType === 'character'
        ? state.characters.find((c) => c.id === selectedTokenId)
        : state.npcInstances.find((n) => n.id === selectedTokenId);
      if (!token) return;
      const latest = parseNPCHp(token.notes, 30);
      const next = edit(latest);
      const notes = formatNPCHp(next.hp, next.maxHp, latest.notes);
      const result = selectedTokenType === 'character'
        ? await updateCharacterDetails(selectedTokenId, { notes })
        : await updateNPCInstanceDetails(selectedTokenId, { notes });
      if (!result.success) showToast(result.error || 'Unable to save HP', 'error');
    });

  const handleHpEntry = (input: HTMLInputElement, field: 'hp' | 'maxHp') => {
    const next = readHpEntry(input.value, hpState[field]);
    // Show the saved number again; a change re-renders the box with the new one.
    input.value = String(hpState[field]);
    if (next === null || next === hpState[field]) return;
    void saveHp((latest) => ({ ...latest, [field]: next }));
  };

  const handleAdjustHp = (delta: number) => saveHp((latest) => ({ ...latest, hp: latest.hp + delta }));

  const updateDetails = (patch: { size?: TokenSize; statusRingColor?: string | null }) =>
    isNpc ? updateNPCInstanceDetails(selectedTokenId, patch) : updateCharacterDetails(selectedTokenId, patch);

  const handleRename = async (newName: string) => {
    const trimmed = newName.trim();
    if (!trimmed || trimmed === tokenName) return;
    report(isNpc
      ? await updateNPCInstanceDetails(selectedTokenId, { displayName: trimmed })
      : await updateCharacterDetails(selectedTokenId, { name: trimmed }), 'Unable to rename token');
  };

  const handleChangeSize = async (size: TokenSize) =>
    report(await updateDetails({ size }), 'Unable to resize token');

  const handleSetPhase = async (nextPhase: 'fast' | 'slow') =>
    report(await setPhaseForParticipant(
      { sourceType: isNpc ? 'npc' : 'player', sourceId: selectedTokenId, sourceName: tokenName || 'NPC' },
      nextPhase
    ), 'Unable to set phase');

  const handleToggleVisibility = async () => {
    if (isNpc) {
      report(await updateNPCInstanceDetails(selectedTokenId, { isVisible: !isVisible }), 'Unable to change visibility');
    }
  };

  const handleSetStatusColor = async (color: string | null) =>
    report(await updateDetails({ statusRingColor: color }), 'Unable to change the ring');

  const saveConditions = async (next: string[]) =>
    report(await setTokenConditions(selectedTokenType, selectedTokenId, next), 'Unable to save conditions');

  const hasCondition = (name: string) => conditions.some((item) => item.toLowerCase() === name.toLowerCase());
  const toggleCondition = (name: string) =>
    saveConditions(hasCondition(name)
      ? conditions.filter((item) => item.toLowerCase() !== name.toLowerCase())
      : [...conditions, name]);

  const handleAddCustomTag = () => {
    const trimmed = customTagInput.trim();
    setCustomTagInput('');
    if (trimmed && !hasCondition(trimmed)) void saveConditions([...conditions, trimmed]);
  };

  const handleDuplicate = async () => {
    const result = await duplicateNPC(selectedTokenId);
    if (report(result, 'Unable to copy token') && result.instance) selectToken(result.instance.id, 'npc');
  };

  const handleDelete = async () => {
    const result = selectedTokenType === 'character'
      ? await removeCharacterFromMap(selectedTokenId)
      : await removeNPCFromMap(selectedTokenId);
    if (result.success) clearSelection();
    else showToast(result.error || 'Unable to remove token', 'error');
  };

  return (
    <div
      ref={cardRef}
      role="dialog"
      aria-label={tokenName}
      className="absolute z-40 max-h-[calc(100%-1rem)] w-72 overflow-y-auto rounded-3xl border border-white/15 bg-slate-950/75 p-4 shadow-2xl backdrop-blur-2xl text-slate-100 pointer-events-auto"
      style={{ left: `${position.left}px`, top: `${position.top}px` }}
    >
      {/* 1. Header: Name (Editable for GM & Own PC) & Size */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-2.5 gap-2">
        <div className="flex items-center gap-1.5 flex-1 min-w-0">
          {canRename ? (
            <input
              type="text"
              aria-label="Token name"
              key={tokenName}
              defaultValue={tokenName}
              onBlur={(e) => handleRename(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.currentTarget.blur();
                }
              }}
              className="w-full truncate rounded bg-transparent px-1 font-bold text-xs text-slate-100 focus:bg-slate-900 focus:outline-none border border-transparent focus:border-slate-700"
            />
          ) : (
            <span className="w-full truncate px-1 font-bold text-xs text-slate-100">
              {tokenName}
            </span>
          )}
        </div>

        {canResize && (
          <select
            aria-label="Token size"
            value={tokenSize}
            onChange={(e) => handleChangeSize(e.target.value as TokenSize)}
            className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] uppercase text-slate-200 focus:outline-none"
          >
            {SIZE_OPTIONS.map((sz) => (
              <option key={sz} value={sz}>
                {sz}
              </option>
            ))}
          </select>
        )}

        <button
          onClick={clearSelection}
          aria-label="Close"
          className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      {/* 2. Hit Points Tracking (Editable HP for GM & Own PC; Hidden for Players on NPCs) */}
      {canSeeHp && (
        <div className="mt-2.5 rounded-xl border border-slate-800/80 bg-slate-900/60 p-2.5">
          <div className="flex items-center justify-between text-xs mb-2">
            <span className="flex items-center gap-1 font-medium text-rose-400" title="Type -7 or +5 in the box to change it by that much">
              ❤️ Hit Points
            </span>
            {canEditHp ? (
              <div className="flex items-center gap-1 font-mono text-xs">
                <input
                  type="text"
                  autoComplete="off"
                  aria-label="Current HP. Type -7 or +5 to change it."
                  key={`hp:${hpState.hp}`}
                  defaultValue={hpState.hp}
                  onBlur={(e) => handleHpEntry(e.target, 'hp')}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                  className="w-12 text-center rounded bg-slate-950 border border-slate-700 px-1 py-0.5 font-bold text-slate-100 focus:border-rose-500 focus:outline-none"
                  title="Current HP"
                />
                <span className="text-slate-500">/</span>
                <input
                  type="text"
                  autoComplete="off"
                  aria-label="Max HP"
                  key={`maxHp:${hpState.maxHp}`}
                  defaultValue={hpState.maxHp}
                  onBlur={(e) => handleHpEntry(e.target, 'maxHp')}
                  onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }}
                  className="w-12 text-center rounded bg-slate-950 border border-slate-700 px-1 py-0.5 font-bold text-slate-100 focus:border-rose-500 focus:outline-none"
                  title="Max HP"
                />
              </div>
            ) : (
              <span className="font-mono font-bold text-slate-200">
                {hpState.hp} / {hpState.maxHp}
              </span>
            )}
          </div>
          {canEditHp && (
            <div className="grid grid-cols-6 gap-1">
              {[-10, -5, -1, 1, 5, 10].map((delta) => (
                <button
                  key={delta}
                  onClick={() => handleAdjustHp(delta)}
                  className={`rounded-lg py-1 font-mono text-[10px] font-semibold transition-all ${
                    delta < 0
                      ? 'bg-rose-950/80 text-rose-300 hover:bg-rose-900 border border-rose-800/50'
                      : 'bg-emerald-950/80 text-emerald-300 hover:bg-emerald-900 border border-emerald-800/50'
                  }`}
                >
                  {delta > 0 ? `+${delta}` : delta}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {/* 3. Fast / Slow Phase Toggle (If Stormlight Initiative Phase turned on) */}
      {canSeePhase && (
        <div className="mt-2.5 flex items-center justify-between rounded-xl border border-slate-800 bg-slate-900 p-1">
          <button
            onClick={() => handleSetPhase('fast')}
            className={`flex-1 flex items-center justify-center gap-1 rounded-lg py-1 text-xs font-semibold transition-all ${
              currentPhase === 'fast'
                ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            <Zap className="h-3 w-3" /> FAST Phase
          </button>
          <button
            onClick={() => handleSetPhase('slow')}
            className={`flex-1 flex items-center justify-center gap-1 rounded-lg py-1 text-xs font-semibold transition-all ${
              currentPhase === 'slow'
                ? 'bg-blue-500/20 text-blue-300 border border-blue-500/40'
                : 'text-slate-400 hover:text-slate-200'
            }`}
          >
            SLOW Phase
          </button>
        </div>
      )}

      {/* 4. Status Conditions & Color Rings */}
      <div className="mt-2.5 border-t border-slate-800 pt-2">
        <button
          onClick={() => setShowConditionsMenu((prev) => !prev)}
          className="flex w-full items-center justify-between rounded-xl border border-slate-800 bg-slate-900/60 px-2.5 py-1.5 text-xs text-slate-300 hover:bg-slate-800/80"
        >
          <span className="flex items-center gap-1.5 font-medium">
            <Tag className="h-3.5 w-3.5 text-amber-400" />
            Status Conditions & Ring
          </span>
          <span className="text-[10px] font-semibold text-blue-400">
            {showConditionsMenu ? 'Hide' : 'Manage'}
          </span>
        </button>

        {showConditionsMenu && (
          <div className="mt-2 space-y-2 rounded-xl border border-slate-800 bg-slate-950 p-2.5">
            {/* Color Rings */}
            <div className="flex items-center justify-between px-1">
              <span className="text-[10px] font-semibold text-slate-400 uppercase">Ring Color</span>
              <div className="flex items-center gap-1.5">
                {STATUS_RING_OPTIONS.map((opt) => (
                  <button
                    key={opt.label}
                    onClick={() => void handleSetStatusColor(opt.color)}
                    title={opt.label}
                    aria-label={`Ring: ${opt.label}`}
                    aria-pressed={statusRingColor === opt.color}
                    className={`h-4 w-4 rounded-full border transition-transform hover:scale-110 ${
                      statusRingColor === opt.color ? 'border-white ring-2 ring-white/60' : 'border-slate-700'
                    }`}
                    style={{ backgroundColor: opt.color || '#334155' }}
                  />
                ))}
              </div>
            </div>

            <div className="border-t border-slate-800 pt-2">
              <div className="flex flex-wrap gap-1">
                {CONDITION_PRESETS.map(({ name, glyph }) => (
                  <button
                    key={name}
                    onClick={() => void toggleCondition(name)}
                    aria-pressed={hasCondition(name)}
                    disabled={!hasCondition(name) && conditions.length >= MAX_CONDITIONS}
                    className={`rounded-full border px-2 py-0.5 text-[10px] transition-colors disabled:opacity-40 ${
                      hasCondition(name)
                        ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                    }`}
                  >
                    {glyph} {name}
                  </button>
                ))}
              </div>
              <div className="mt-2 flex items-center gap-1">
                <input
                  type="text"
                  value={customTagInput}
                  maxLength={MAX_CONDITION_LENGTH}
                  onChange={(e) => setCustomTagInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleAddCustomTag()}
                  placeholder="Something else…"
                  aria-label="Add another condition"
                  className="min-w-0 flex-1 rounded-lg border border-slate-800 bg-slate-900 px-2 py-1 text-xs text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none"
                />
                <button
                  onClick={handleAddCustomTag}
                  aria-label="Add condition"
                  className="rounded-lg bg-blue-600 px-2 py-1 text-xs font-semibold text-white hover:bg-blue-500"
                >
                  <Plus className="h-3 w-3" />
                </button>
              </div>
            </div>
          </div>
        )}

        {conditions.length > 0 && (
          <div className="mt-2 flex flex-wrap gap-1">
            {conditions.map((condition) => (
              <button
                key={condition}
                onClick={() => void toggleCondition(condition)}
                className="inline-flex items-center gap-1 rounded-full bg-slate-800 px-2 py-0.5 text-[10px] text-slate-200 hover:bg-rose-950 hover:text-rose-300"
                title="Click to remove"
                aria-label={`Remove ${condition}`}
              >
                {conditionGlyph(condition)} {condition} ×
              </button>
            ))}
          </div>
        )}
      </div>

      {/* 5. Visibility (GM Only) & Delete */}
      {isGM && (
        <div className="mt-2.5 flex items-center justify-between border-t border-slate-800 pt-2.5">
          {selectedTokenType === 'npc' ? (
            <button
              onClick={handleToggleVisibility}
              className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium transition-all ${
                isVisible
                  ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/30'
                  : 'bg-amber-500/10 text-amber-300 border border-amber-500/30'
              }`}
            >
              {isVisible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />}
              {isVisible ? 'Visible to Players' : 'Hidden from Players'}
            </button>
          ) : (
            <div />
          )}

          {selectedTokenType === 'npc' && (
            <button
              onClick={() => void handleDuplicate()}
              title="Place another like this"
              aria-label="Place another like this"
              className="ml-auto rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200 transition-colors"
            >
              <Copy className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            onClick={handleDelete}
            title="Remove from map"
            className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-950 hover:text-rose-300 transition-colors"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </div>
  );
};
