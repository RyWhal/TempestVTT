import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Map as MapIcon,
  Crown,
  Wifi,
  WifiOff,
  LogOut,
  Settings,
  X,
  Volume2,
  VolumeX,
  Sparkles,
  Copy,
  Check,
  Link2,
} from 'lucide-react';
import { MapCanvas } from '../map/MapCanvas';
import { PingEdgeArrows } from '../map/PingEdgeArrows';
import { ChatPanel } from '../chat/ChatPanel';
import { DicePanel } from '../dice/DicePanel';
import { DiceRollOverlay } from '../dice/DiceRollOverlay';
import { RemoteRollPopups } from '../dice/RemoteRollPopups';
import { MapManager } from '../gm/MapManager';
import { GMSettings } from '../gm/GMSettings';
import { InitiativePanel } from '../initiative/InitiativePanel';
import { TurnBar } from '../initiative/TurnBar';
import { LeftToolbar, type ActivePanelTab } from './LeftToolbar';
import { TokenHubPanel } from './TokenHubPanel';
import { PlayerAccentPicker } from './PlayerAccentPicker';
import { PlayerAccentList } from './PlayerAccentList';
import { useSessionStore, useIsGM } from '../../stores/sessionStore';
import { useAudioStore } from '../../stores/audioStore';
import { useSession } from '../../hooks/useSession';
import { useToast } from '../shared/Toast';
import { ErrorBoundary } from '../shared/ErrorBoundary';
import { inviteLink } from '../../lib/sessionCode';
import { useMotionStore } from '../../stores/motionStore';

// On a phone it fills the space beside the toolbar, which stays in reach.
const DRAWER_WIDTH_CLASS = 'max-sm:left-[4.5rem] sm:w-80 2xl:w-96';

export const PlaySession: React.FC = () => {
  const navigate = useNavigate();
  const { showToast } = useToast();
  const session = useSessionStore((state) => state.session);
  const currentUser = useSessionStore((state) => state.currentUser);
  const connectionStatus = useSessionStore((state) => state.connectionStatus);
  const isGM = useIsGM();
  const { leaveSession, claimGM, releaseGM, loadChatData, loadInitiativeData, loadNpcTemplateData } = useSession();

  // Panel state driven by left toolbar dock
  const [activePanel, setActivePanel] = useState<ActivePanelTab>(
    // A phone has no room for the map and a panel side by side: show the map.
    () => (window.matchMedia?.('(max-width: 639px)').matches ? null : 'tokens')
  );
  const [isMeasureMode, setIsMeasureMode] = useState(false);
  const [isPingMode, setIsPingMode] = useState(false);

  useEffect(() => {
    if (connectionStatus === 'disconnected' || connectionStatus === 'reconnecting') {
      return;
    }

    if (!session?.id) {
      return;
    }

    if (activePanel === 'chat' || activePanel === 'dice') {
      void loadChatData(session.id);
    }
  }, [session?.id, activePanel, connectionStatus, loadChatData]);

  // Token cards and the turn bar show initiative without its panel being open.
  useEffect(() => {
    if (session?.id && connectionStatus === 'connected') void loadInitiativeData(session.id);
  }, [session?.id, connectionStatus, loadInitiativeData]);

  useEffect(() => {
    if (isGM && session?.id && connectionStatus === 'connected') {
      void loadNpcTemplateData(session.id);
    }
  }, [isGM, session?.id, connectionStatus, loadNpcTemplateData]);

  const isMuted = useAudioStore((state) => state.isMuted);
  const toggleMute = useAudioStore((state) => state.toggleMute);
  const reduceMotion = useMotionStore((state) => state.reduceMotion);
  const toggleReduceMotion = useMotionStore((state) => state.toggleReduceMotion);
  const [copied, setCopied] = useState<'code' | 'link' | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  if (!session || !currentUser) return null;

  const handleReleaseGM = async () => {
    const confirmed = confirm('Release the GM role? Any player can then claim it.');
    if (!confirmed) return;

    const result = await releaseGM();
    if (!result.success) {
      showToast(result.error || 'Failed to release GM', 'error');
    }
  };

  // Maps and GM Settings only render for the GM. If the role is released (or
  // taken) while one is open, show the token hub rather than an empty drawer.
  const visiblePanel: ActivePanelTab =
    !isGM && (activePanel === 'maps' || activePanel === 'settings') ? 'tokens' : activePanel;

  const handleCopy = async (what: 'code' | 'link') => {
    const text = what === 'code' ? session.code : inviteLink(window.location.origin, session.code);
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
    } catch {
      showToast(what === 'code' ? `Table code: ${text}` : text, 'info');
    }
  };

  const handleLeave = async () => {
    const message = isGM
      ? 'Leave this table? You give up the GM seat, and anyone can claim it.'
      : 'Leave this table? Your character becomes free for others to claim.';
    if (!confirm(message)) return;
    await leaveSession();
    navigate('/');
  };

  const connectionLabel =
    connectionStatus === 'connected'
      ? 'Connected'
      : connectionStatus === 'reconnecting'
      ? 'Reconnecting…'
      : connectionStatus === 'connecting'
      ? 'Connecting…'
      : 'Disconnected: changes by others will not show up';

  const handleClaimGM = async () => {
    const confirmed = confirm('Assume GM permissions for this table?');
    if (!confirmed) return;

    const result = await claimGM();
    showToast(
      result.success ? 'You are now the GM.' : result.error || 'Failed to claim GM',
      result.success ? 'success' : 'error'
    );
  };

  return (
    <div className="tempest-shell flex h-screen h-dvh w-screen flex-col overflow-hidden bg-slate-950 font-sans">
      {/* Top Floating Glassmorphic Pill Header */}
      <header className="absolute top-3 right-3 z-30 flex h-10 items-center justify-end pointer-events-none">
        {/* Right Status Controls */}
        <div className="flex items-center gap-2 pointer-events-auto">
          <div className="flex items-center gap-1 rounded-full border border-white/15 bg-slate-950/50 px-2.5 py-1.5 sm:gap-2.5 sm:px-3.5 backdrop-blur-2xl shadow-2xl">
            {session.code && (
              <button
                onClick={() => void handleCopy('code')}
                title="Copy the table code"
                aria-label={`Table code ${session.code}. Click to copy.`}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-700 bg-slate-800/80 whitespace-nowrap px-2 py-0.5 font-mono text-[11px] tracking-wider max-sm:tracking-normal text-slate-200 transition-all hover:bg-slate-700 active:scale-95"
              >
                {copied === 'code' ? 'Copied' : session.code}
                {copied === 'code' ? (
                  <Check className="h-3 w-3 text-emerald-400 animate-badge-pop" />
                ) : (
                  <Copy className="h-3 w-3 text-slate-400 max-sm:hidden" />
                )}
              </button>
            )}

            {session.code && (
              <button
                onClick={() => void handleCopy('link')}
                title="Copy an invite link"
                aria-label={copied === 'link' ? 'Invite link copied' : 'Copy an invite link'}
                className="rounded-lg p-1 text-slate-400 transition-colors hover:bg-slate-800 hover:text-slate-200"
              >
                {copied === 'link'
                  ? <Check className="h-3.5 w-3.5 text-emerald-400 animate-badge-pop" />
                  : <Link2 className="h-3.5 w-3.5" />}
              </button>
            )}

            <span
              role="status"
              title={connectionLabel}
              aria-label={connectionLabel}
              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] ${
                connectionStatus === 'connected'
                  ? 'bg-emerald-500/10 text-emerald-300 border border-emerald-500/20'
                  : connectionStatus === 'reconnecting' || connectionStatus === 'connecting'
                  ? 'bg-amber-500/10 text-amber-300 border border-amber-500/20 animate-soft-pulse'
                  : 'bg-red-500/10 text-red-300 border border-red-500/20'
              }`}
            >
              {connectionStatus === 'connected' ? (
                <Wifi className="h-3 w-3" />
              ) : (
                <WifiOff className="h-3 w-3" />
              )}
            </span>

            <PlayerAccentPicker />
            <PlayerAccentList />

            {isGM ? (
              <button
                onClick={() => void handleReleaseGM()}
                className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-xs text-amber-300 hover:bg-amber-500/20"
                title="Release GM role"
              >
                <Crown className="h-3 w-3" /> GM
              </button>
            ) : (
              <button
                onClick={handleClaimGM}
                className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-xs text-slate-300 hover:bg-slate-700"
              >
                <Crown className="h-3 w-3 text-amber-400" /> GM
              </button>
            )}

            <button
              onClick={toggleMute}
              title={isMuted ? 'Unmute Sound Effects' : 'Mute Sound Effects'}
              className={`rounded-lg p-1 transition-colors ${
                isMuted
                  ? 'text-rose-400 hover:bg-rose-500/20'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
            </button>

            <button
              onClick={toggleReduceMotion}
              aria-pressed={reduceMotion}
              aria-label="Reduce motion"
              title={reduceMotion ? 'Reduce motion is on: animations are off' : 'Reduce motion: turn animations off'}
              className={`rounded-lg p-1 transition-colors ${
                reduceMotion
                  ? 'bg-slate-800 text-slate-500'
                  : 'text-slate-400 hover:bg-slate-800 hover:text-slate-200'
              }`}
            >
              <span className="relative block h-3.5 w-3.5">
                <Sparkles className="h-3.5 w-3.5" />
                {reduceMotion && (
                  <span className="absolute left-1/2 top-1/2 h-[1.5px] w-[130%] -translate-x-1/2 -translate-y-1/2 rotate-45 rounded bg-rose-400" />
                )}
              </span>
            </button>

            <button
              onClick={() => void handleLeave()}
              title="Leave the table"
              aria-label="Leave the table"
              className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <LogOut className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      </header>

      {/* Main Full-Screen Tabletop Canvas View & Floating Overlays */}
      <div className="relative flex-1 overflow-hidden">
        {/* Map Canvas - Full Edge-to-Edge Coverage */}
        <div className="absolute inset-0 z-0">
          <ErrorBoundary label="The map">
            <MapCanvas isMeasureMode={isMeasureMode} isPingMode={isPingMode} />
          </ErrorBoundary>
        </div>

        <TurnBar />
        <PingEdgeArrows drawerOpen={visiblePanel !== null} />
        <DiceRollOverlay drawerOpen={activePanel !== null} />
        <RemoteRollPopups suppressed={visiblePanel === 'dice'} onOpenDice={() => setActivePanel('dice')} />

        {/* Floating Left Toolbar */}
        <LeftToolbar
          activePanel={activePanel}
          onSelectPanel={setActivePanel}
          isMeasureMode={isMeasureMode}
          onToggleMeasureMode={setIsMeasureMode}
          isPingMode={isPingMode}
          onTogglePingMode={setIsPingMode}
        />

        {/* Collapsible Floating Right Liquid Glass Drawer */}
        {visiblePanel !== null && (
          <aside className={`absolute right-3 top-14 bottom-3 z-20 ${DRAWER_WIDTH_CLASS} animate-drawer-in flex flex-col rounded-3xl border border-white/15 bg-slate-950/90 shadow-2xl overflow-hidden text-slate-100`}>
            <div key={visiblePanel} className="flex-1 overflow-hidden animate-fade-in">
              <ErrorBoundary label="This panel">
                {visiblePanel === 'tokens' && (
                  <TokenHubPanel onClose={() => setActivePanel(null)} />
                )}
                {visiblePanel === 'initiative' && (
                  <div className="h-full p-2">
                    <InitiativePanel />
                  </div>
                )}
                {visiblePanel === 'maps' && isGM && (
                  <div className="flex h-full flex-col">
                    <div className="flex items-center justify-between border-b border-slate-800/80 p-3">
                      <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                        <MapIcon className="h-4 w-4 text-blue-400" /> Map Manager
                      </h2>
                      <button
                        onClick={() => setActivePanel(null)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2">
                      <MapManager />
                    </div>
                  </div>
                )}
                {visiblePanel === 'chat' && (
                  <div className="h-full overflow-hidden">
                    <ChatPanel />
                  </div>
                )}
                {visiblePanel === 'dice' && (
                  <div className="h-full overflow-hidden p-2">
                    <DicePanel />
                  </div>
                )}
                {visiblePanel === 'settings' && isGM && (
                  <div className="flex h-full flex-col">
                    <div className="flex items-center justify-between border-b border-slate-800/80 p-3">
                      <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
                        <Settings className="h-4 w-4 text-blue-400" /> GM Settings
                      </h2>
                      <button
                        onClick={() => setActivePanel(null)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                    <div className="flex-1 overflow-y-auto p-2">
                      <GMSettings />
                    </div>
                  </div>
                )}
              </ErrorBoundary>
            </div>
          </aside>
        )}
      </div>
    </div>
  );
};
