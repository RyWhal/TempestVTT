import React, { useMemo, useRef, useState } from 'react';
import {
  BookOpen, Eye, EyeOff, Ghost, ImagePlus, Library, Pencil, Plus, Search, Trash2, Upload, User, Users, X,
} from 'lucide-react';
import { EmptyState } from '../shared/EmptyState';
import { useToast } from '../shared/Toast';
import { GlobalAssetBrowser } from '../gm/GlobalAssetBrowser';
import { useMapStore } from '../../stores/mapStore';
import { useIsGM, useSessionStore } from '../../stores/sessionStore';
import { useNPCs } from '../../hooks/useNPCs';
import { useCharacters } from '../../hooks/useCharacters';
import type { GlobalAsset } from '../../hooks/useGlobalAssets';
import { formatNPCHp, parseNPCHp, trackedHp } from '../../lib/npcHp';
import { prepareTokenImage } from '../../lib/tokenImage';
import { findOpenSpot } from '../../lib/tokenSpawn';
import { getTokenPixelSize } from '../../lib/tokenSizing';
import type { Character, NPCInstance, NPCTemplate, TokenSize } from '../../types';

const SIZE_OPTIONS: TokenSize[] = ['tiny', 'small', 'medium', 'large', 'huge', 'gargantuan'];

type HubTab = 'pcs' | 'library' | 'active';
type Outcome = { success: boolean; error?: string };

const FIELD = 'rounded-lg border border-slate-800 bg-slate-900 px-2.5 py-1.5 text-xs text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none';
const SMALL_BUTTON = 'inline-flex items-center gap-0.5 rounded-md px-2 py-0.5 text-[10px] font-medium transition-colors';
const BLUE = `${SMALL_BUTTON} bg-blue-600/20 text-blue-300 hover:bg-blue-600/40`;
const GREY = `${SMALL_BUTTON} bg-slate-800 text-slate-300 hover:bg-slate-700`;
const RED = `${SMALL_BUTTON} bg-rose-500/10 text-rose-400 hover:bg-rose-500/20`;

const Portrait: React.FC<{ url: string | null; name: string; tone: string }> = ({ url, name, tone }) =>
  url ? (
    <img src={url} alt="" loading="lazy" className={`h-8 w-8 shrink-0 rounded-full border object-cover ${tone}`} />
  ) : (
    <div className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border bg-slate-800 text-xs font-bold ${tone}`}>
      {name.charAt(0).toUpperCase()}
    </div>
  );

const HubCard: React.FC<{
  url: string | null; name: string; detail: React.ReactNode; tone: string; onOpen?: () => void; children: React.ReactNode;
}> = ({ url, name, detail, tone, onOpen, children }) => (
  <li className="rounded-xl border border-slate-800 bg-slate-950/60 p-2.5 transition-colors hover:border-slate-700">
    <div className="flex items-center gap-2">
      <Portrait url={url} name={name} tone={tone} />
      <div className="min-w-0 flex-1">
        {onOpen ? (
          <button onClick={onOpen} title="Show on the map" className="block max-w-full truncate text-xs font-medium text-slate-200 hover:underline">
            {name}
          </button>
        ) : (
          <p className="truncate text-xs font-medium text-slate-200">{name}</p>
        )}
        <p className="truncate text-[10px] text-slate-400">{detail}</p>
      </div>
    </div>
    <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-slate-800/60 pt-2">{children}</div>
  </li>
);

interface TokenHubPanelProps {
  onClose?: () => void;
}

export const TokenHubPanel: React.FC<TokenHubPanelProps> = ({ onClose }) => {
  const isGM = useIsGM();
  const username = useSessionStore((state) => state.currentUser?.username);
  const { showToast } = useToast();
  const activeMap = useMapStore((state) => state.activeMap);
  const characters = useMapStore((state) => state.characters);
  const npcTemplates = useMapStore((state) => state.npcTemplates);
  const npcInstances = useMapStore((state) => state.npcInstances);
  const placed = useMapStore((state) => (activeMap ? state.tokenPositionsByMap[activeMap.id]?.characters : undefined));
  const getMapViewportCenter = useMapStore((state) => state.getMapViewportCenter);
  const centerViewportOnToken = useMapStore((state) => state.centerViewportOnToken);
  const selectToken = useMapStore((state) => state.selectToken);

  const {
    addNPCToMap, createNPCTemplate, updateNPCTemplateDetails, deleteNPCTemplate, updateNPCInstanceDetails, removeNPCFromMap,
  } = useNPCs();
  const {
    myCharacter, claimCharacter, releaseCharacter, createCharacter, updateCharacterToken, deleteCharacter,
    moveCharacterPosition, removeCharacterFromMap,
  } = useCharacters();

  const [activeTab, setActiveTab] = useState<HubTab>('library');
  const tab: HubTab = !isGM && activeTab === 'library' ? 'pcs' : activeTab;
  const [query, setQuery] = useState('');
  const [openForm, setOpenForm] = useState<'pc' | 'npc' | null>(null);
  const [editing, setEditing] = useState<NPCTemplate | null>(null);
  const [showAssets, setShowAssets] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [name, setName] = useState('');
  const [size, setSize] = useState<TokenSize>('medium');
  const [hp, setHp] = useState('30');
  const [tokenFile, setTokenFile] = useState<File | null>(null);
  const [asset, setAsset] = useState<GlobalAsset | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const portraitInputRef = useRef<HTMLInputElement>(null);
  const portraitFor = useRef<string | null>(null);

  const matches = (text: string | null | undefined) => (text ?? '').toLowerCase().includes(query.trim().toLowerCase());
  const activeNpcs = useMemo(
    () => (activeMap ? npcInstances.filter((npc) => npc.mapId === activeMap.id && (isGM || npc.isVisible)) : []),
    [npcInstances, activeMap, isGM]
  );
  const isMine = (pc: Character) => Boolean(username) && pc.claimedByUsername === username;
  const shownPCs = characters.filter((pc) => matches(pc.name) || matches(pc.claimedByUsername))
    .sort((a, b) => Number(isMine(b)) - Number(isMine(a)));
  const shownTemplates = npcTemplates.filter((template) => matches(template.name));
  const shownNpcs = activeNpcs.filter((npc) => matches(npc.displayName));
  const unplaced = characters.filter((pc) => !placed?.[pc.id]);

  /** Show the error, if there was one. */
  const report = (result: Outcome, fallback: string) => {
    if (!result.success) showToast(result.error || fallback, 'error');
    return result.success;
  };

  const openSpot = (tokenSize: TokenSize = 'medium', alsoTaken: Array<{ x: number; y: number }> = []) => {
    const center = getMapViewportCenter();
    if (!activeMap) return center;
    const step = getTokenPixelSize({
      gridCellSize: activeMap.gridCellSize, tokenSizeOverrideEnabled: activeMap.tokenSizeOverrideEnabled,
      mediumTokenSizePx: activeMap.mediumTokenSizePx, size: tokenSize,
    });
    const store = useMapStore.getState();
    const taken = [
      ...Object.values(store.tokenPositionsByMap[activeMap.id]?.characters ?? {}),
      ...store.npcInstances.filter((npc) => npc.mapId === activeMap.id).map((npc) => ({ x: npc.positionX, y: npc.positionY })),
      ...alsoTaken,
    ];
    return findOpenSpot({ x: center.x - step / 2, y: center.y - step / 2 }, taken, step, activeMap);
  };

  const show = (id: string, type: 'character' | 'npc') => {
    selectToken(id, type);
    centerViewportOnToken(id, type);
  };

  const placePC = async (pc: Pick<Character, 'id' | 'size'>) => {
    if (!activeMap) {
      showToast('There is no map on the table yet', 'info');
      return;
    }
    const spot = openSpot(pc.size);
    if (report(await moveCharacterPosition(pc.id, spot.x, spot.y, activeMap.id), 'Unable to place PC')) show(pc.id, 'character');
  };

  const placeAllPCs = async () => {
    if (!activeMap) return;
    // PCs already on this map stay where their players put them.
    const spots: Array<{ x: number; y: number }> = [];
    unplaced.forEach((pc) => spots.push(openSpot(pc.size, spots)));
    const results = await Promise.all(unplaced.map((pc, index) =>
      moveCharacterPosition(pc.id, spots[index].x, spots[index].y, activeMap.id)));
    const failed = results.filter((result) => !result.success);
    if (failed.length) showToast(`${failed.length} PCs could not be placed: ${failed[0].error}`, 'error');
  };

  const closeForm = () => {
    setOpenForm(null);
    setEditing(null);
    setName('');
    setSize('medium');
    setHp('30');
    setTokenFile(null);
    setAsset(null);
  };

  const startEditing = (template: NPCTemplate) => {
    setEditing(template);
    setName(template.name);
    setSize(template.defaultSize);
    setHp(String(parseNPCHp(template.notes).maxHp));
    setTokenFile(null);
    setAsset(null);
    setOpenForm('npc');
  };

  const pickImage = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return null;
    const prepared = await prepareTokenImage(file);
    if ('error' in prepared) {
      showToast(prepared.error, 'error');
      return null;
    }
    return prepared.file;
  };

  const handleCreatePC = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || isSubmitting) return;
    setIsSubmitting(true);
    const result = await createCharacter(name.trim(), tokenFile ?? undefined);
    // A player who makes a character is playing it.
    const claimed = result.success && result.character && !isGM && !myCharacter
      ? await claimCharacter(result.character.id)
      : null;
    setIsSubmitting(false);
    if (!report(result, 'Failed to create character')) return;
    if (claimed) report(claimed, 'Unable to claim your new character');
    closeForm();
    if (activeMap && result.character) await placePC(result.character);
  };

  const handleSaveNPC = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!name.trim() || isSubmitting) return;
    const maxHp = Math.max(1, parseInt(hp, 10) || 1);
    setIsSubmitting(true);
    const result = editing
      ? await updateNPCTemplateDetails(editing.id, {
          name: name.trim(), defaultSize: size, notes: formatNPCHp(maxHp, maxHp, parseNPCHp(editing.notes).notes),
        })
      : await createNPCTemplate(name.trim(), size, tokenFile ?? undefined, undefined, asset?.imageUrl, maxHp);
    setIsSubmitting(false);
    if (report(result, 'Failed to save NPC')) closeForm();
  };

  const handleSpawn = async (template: NPCTemplate) => {
    if (!activeMap) {
      showToast('Put a map on the table first', 'info');
      return;
    }
    const result = await addNPCToMap(template.id, openSpot(template.defaultSize));
    if (report(result, 'Failed to place NPC') && result.instance) show(result.instance.id, 'npc');
  };

  const handleDeletePC = async (pc: Character) => {
    if (!confirm(`Delete ${pc.name} for good? Their notes and inventory go too.`)) return;
    report(await deleteCharacter(pc.id), 'Unable to delete character');
  };
  const handleDeleteTemplate = async (template: NPCTemplate) => {
    if (!confirm(`Delete ${template.name} from the library? Copies already on a map stay.`)) return;
    if (report(await deleteNPCTemplate(template.id), 'Unable to delete NPC') && editing?.id === template.id) closeForm();
  };

  const tabButton = (id: HubTab, label: string, count: number) => (
    <button
      role="tab"
      aria-selected={tab === id}
      onClick={() => { setActiveTab(id); closeForm(); }}
      className={`flex-1 rounded-md py-1.5 text-xs font-medium transition-all ${
        tab === id ? 'bg-blue-600 text-white shadow-sm' : 'text-slate-400 hover:text-slate-200'
      }`}
    >
      {label} ({count})
    </button>
  );

  const canAddPC = tab === 'pcs' && (isGM || !myCharacter);
  const formFor = tab === 'pcs' ? 'pc' : 'npc';
  const imageButton = (
    <button type="button" onClick={() => fileInputRef.current?.click()} className={`${FIELD} flex min-w-0 items-center gap-1 hover:bg-slate-800`}>
      <Upload className="h-3 w-3 shrink-0" />
      <span className="truncate">{tokenFile?.name ?? 'Picture'}</span>
    </button>
  );

  return (
    <div className="flex h-full w-full flex-col text-slate-100">
      <div className="flex items-center justify-between border-b border-slate-800 p-4">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-slate-100">
            <User className="h-4 w-4 text-blue-400" />
            Players & Tokens
          </h2>
          <p className="text-xs text-slate-400">Characters & Monsters</p>
        </div>
        {onClose && (
          <button onClick={onClose} aria-label="Close" className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200">
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      <div role="tablist" className="flex border-b border-slate-800 bg-slate-950/50 p-1">
        {tabButton('pcs', 'PCs', characters.length)}
        {isGM && tabButton('library', 'Library', npcTemplates.length)}
        {tabButton('active', isGM ? 'On map' : 'NPCs', activeNpcs.length)}
      </div>

      <div className="space-y-3 p-3 pb-0">
        <div className="flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="absolute left-2.5 top-2 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search by name"
              aria-label="Search by name"
              className="w-full rounded-xl border border-slate-800 bg-slate-950 py-1.5 pl-8 pr-3 text-xs text-slate-200 placeholder-slate-500 focus:border-blue-500 focus:outline-none"
            />
          </div>
          {(canAddPC || (isGM && tab === 'library')) && (
            <button
              onClick={() => (openForm ? closeForm() : setOpenForm(formFor))}
              className="flex shrink-0 items-center gap-1 rounded-xl bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white shadow-md shadow-blue-500/20 transition-all hover:bg-blue-500"
            >
              <Plus className="h-3.5 w-3.5" /> {tab === 'pcs' ? (isGM ? 'Add PC' : 'New PC') : 'Add NPC'}
            </button>
          )}
        </div>

        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (event) => {
            const file = await pickImage(event);
            if (!file) return;
            setTokenFile(file);
            setAsset(null);
          }}
        />
        <input
          ref={portraitInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={async (event) => {
            const id = portraitFor.current;
            const file = await pickImage(event);
            if (id && file) report(await updateCharacterToken(id, file), 'Unable to change the picture');
          }}
        />

        {openForm === 'pc' && canAddPC && (
          <form onSubmit={handleCreatePC} className="flex flex-col gap-2 rounded-xl border border-blue-500/30 bg-slate-950 p-3 animate-rise-in">
            <input autoFocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Character name" aria-label="Character name" className={FIELD} />
            <div className="flex items-center justify-between gap-2">
              {imageButton}
              <button type="submit" disabled={isSubmitting || !name.trim()} className="shrink-0 rounded-lg bg-blue-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50">
                {isSubmitting ? 'Saving…' : 'Create'}
              </button>
            </div>
          </form>
        )}

        {openForm === 'npc' && isGM && tab === 'library' && (
          <form onSubmit={handleSaveNPC} className="flex flex-col gap-2 rounded-xl border border-blue-500/30 bg-slate-950 p-3 animate-rise-in">
            <div className="flex items-center gap-2">
              {(asset || editing?.tokenUrl) && <Portrait url={asset?.imageUrl ?? editing?.tokenUrl ?? null} name={name || '?'} tone="border-rose-500/30" />}
              <input autoFocus value={name} maxLength={80} onChange={(event) => setName(event.target.value)} placeholder="Name, such as Chasmfiend" aria-label="NPC name" className={`${FIELD} min-w-0 flex-1`} />
            </div>
            <div className="flex items-center gap-2 text-xs text-slate-400">
              <label className="flex items-center gap-1">
                HP
                <input type="number" min={1} value={hp} onChange={(event) => setHp(event.target.value)} className={`${FIELD} w-16`} />
              </label>
              <select value={size} aria-label="Size" onChange={(event) => setSize(event.target.value as TokenSize)} className={`${FIELD} min-w-0 flex-1 capitalize`}>
                {SIZE_OPTIONS.map((option) => <option key={option} value={option}>{option}</option>)}
              </select>
            </div>
            {!editing && (
              <div className="flex gap-2">
                {imageButton}
                <button type="button" onClick={() => setShowAssets(true)} className={`${FIELD} flex min-w-0 flex-1 items-center gap-1 hover:bg-slate-800`}>
                  <Library className="h-3 w-3 shrink-0" />
                  <span className="truncate">{asset?.name ?? 'Token library'}</span>
                </button>
              </div>
            )}
            {editing && <p className="text-[11px] text-slate-400">Copies already on a map keep what they have.</p>}
            <div className="flex gap-2">
              <button type="button" onClick={closeForm} className="flex-1 rounded-lg border border-slate-700 py-1.5 text-xs text-slate-300 hover:bg-slate-800">Cancel</button>
              <button type="submit" disabled={isSubmitting || !name.trim()} className="flex-1 rounded-lg bg-blue-600 py-1.5 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50">
                {isSubmitting ? 'Saving…' : editing ? 'Save' : 'Add to library'}
              </button>
            </div>
          </form>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {tab === 'pcs' && (
          <div className="space-y-3">
            {isGM && activeMap && unplaced.length > 1 && (
              <button onClick={() => void placeAllPCs()} className="flex w-full items-center justify-center gap-1 rounded-xl border border-blue-500/30 bg-blue-600/20 px-3 py-1.5 text-xs font-semibold text-blue-300 transition-all hover:bg-blue-600/40">
                <Plus className="h-3.5 w-3.5" /> Place {unplaced.length} PCs on this map
              </button>
            )}
            {characters.length === 0 ? (
              <EmptyState icon={<Users className="h-5 w-5" />} title="No heroes at the table yet" hint={isGM ? 'Add one above, or let your players make their own.' : 'Make yours with New PC above.'} />
            ) : shownPCs.length === 0 && (
              <EmptyState icon={<Users className="h-5 w-5" />} title="Nobody by that name" hint="Try a shorter search." />
            )}
            <ul className="space-y-2">
              {shownPCs.map((pc) => {
                const isPlaced = Boolean(placed?.[pc.id]);
                const mayEdit = isGM || isMine(pc);
                const owner = isMine(pc) ? 'Yours' : pc.isClaimed ? `Played by ${pc.claimedByUsername}` : 'Not claimed';
                return (
                  <HubCard key={pc.id} url={pc.tokenUrl} name={pc.name} detail={`${owner}${isPlaced ? '' : ', not on this map'}`}
                    tone="border-blue-500/30 text-blue-300" onOpen={isPlaced ? () => show(pc.id, 'character') : undefined}>
                    {!isPlaced && activeMap && (mayEdit || !pc.isClaimed) && <button onClick={() => void placePC(pc)} className={BLUE}><Plus className="h-3 w-3" /> Place</button>}
                    {!pc.isClaimed && <button onClick={async () => report(await claimCharacter(pc.id), 'Unable to claim character')} className={BLUE}>Claim</button>}
                    {pc.isClaimed && mayEdit && <button onClick={async () => report(await releaseCharacter(pc.id), 'Unable to release character')} className={GREY}>Release</button>}
                    {mayEdit && (
                      <button onClick={() => { portraitFor.current = pc.id; portraitInputRef.current?.click(); }} className={GREY} title="Change picture" aria-label={`Change ${pc.name}'s picture`}>
                        <ImagePlus className="h-3 w-3" />
                      </button>
                    )}
                    {isPlaced && mayEdit && (
                      <button onClick={async () => report(await removeCharacterFromMap(pc.id, activeMap?.id), 'Unable to take PC off the map')} className={`${GREY} ml-auto`} title="Take off this map" aria-label={`Take ${pc.name} off this map`}>
                        <X className="h-3 w-3" />
                      </button>
                    )}
                    {isGM && (
                      <button onClick={() => void handleDeletePC(pc)} className={`${RED} ${isPlaced ? '' : 'ml-auto'}`} title="Delete character" aria-label={`Delete ${pc.name}`}>
                        <Trash2 className="h-3 w-3" />
                      </button>
                    )}
                  </HubCard>
                );
              })}
            </ul>
          </div>
        )}

        {tab === 'library' && (shownTemplates.length === 0 ? (
          <EmptyState icon={<BookOpen className="h-5 w-5" />}
            title={npcTemplates.length === 0 ? 'The bestiary is empty' : 'Nothing matches that search'}
            hint={npcTemplates.length === 0 ? 'Add an NPC here, then place as many as you like on any map.' : 'Try a shorter search.'} />
        ) : (
          <ul className="space-y-2">
            {shownTemplates.map((template) => (
              <HubCard key={template.id} url={template.tokenUrl} name={template.name} tone="border-rose-500/30 text-rose-300"
                detail={<span className="capitalize">{template.defaultSize}, {parseNPCHp(template.notes).maxHp} HP</span>}>
                <button onClick={() => void handleSpawn(template)} className={BLUE} title="It arrives hidden from players"><Plus className="h-3 w-3" /> Place</button>
                <button onClick={() => startEditing(template)} className={GREY} aria-label={`Edit ${template.name}`} title="Edit"><Pencil className="h-3 w-3" /></button>
                <button onClick={() => void handleDeleteTemplate(template)} className={`${RED} ml-auto`} aria-label={`Delete ${template.name}`} title="Delete from the library"><Trash2 className="h-3 w-3" /></button>
              </HubCard>
            ))}
          </ul>
        ))}

        {tab === 'active' && (shownNpcs.length === 0 ? (
          <EmptyState icon={<Ghost className="h-5 w-5" />}
            title={activeNpcs.length === 0 ? (isGM ? 'No NPCs on this map' : 'No NPCs in sight') : 'Nobody by that name'}
            hint={activeNpcs.length === 0 ? (isGM ? 'Place some from the Library tab when the party turns the corner.' : 'So far.') : 'Try a shorter search.'} />
        ) : (
          <ul className="space-y-2">
            {shownNpcs.map((npc: NPCInstance) => {
              const npcName = npc.displayName || 'NPC';
              const health = isGM ? trackedHp(npc.notes) : null;
              return (
                <HubCard key={npc.id} url={npc.tokenUrl} name={npcName} tone="border-amber-500/30 text-amber-300" onOpen={() => show(npc.id, 'npc')}
                  detail={<>{health ? `${health.hp} of ${health.maxHp} HP` : <span className="capitalize">{npc.size || 'medium'}</span>}{isGM && !npc.isVisible && ', hidden'}</>}>
                  <button onClick={() => show(npc.id, 'npc')} className={GREY}>Show</button>
                  {isGM && (
                    <>
                      <button onClick={async () => report(await updateNPCInstanceDetails(npc.id, { isVisible: !npc.isVisible }), 'Unable to change visibility')} className={npc.isVisible ? GREY : BLUE}>
                        {npc.isVisible ? <><EyeOff className="mr-0.5 h-3 w-3" /> Hide</> : <><Eye className="mr-0.5 h-3 w-3" /> Reveal</>}
                      </button>
                      <button onClick={async () => report(await removeNPCFromMap(npc.id), 'Unable to remove NPC')} className={`${RED} ml-auto`} title="Remove from map" aria-label={`Remove ${npcName} from the map`}>
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </>
                  )}
                </HubCard>
              );
            })}
          </ul>
        ))}
      </div>

      {showAssets && (
        <GlobalAssetBrowser
          assetType="token"
          onClose={() => setShowAssets(false)}
          onSelect={(picked) => {
            setAsset(picked);
            setTokenFile(null);
            if (!name.trim()) setName(picked.name);
            if (SIZE_OPTIONS.includes(picked.defaultSize as TokenSize)) setSize(picked.defaultSize as TokenSize);
            setShowAssets(false);
          }}
        />
      )}
    </div>
  );
};
