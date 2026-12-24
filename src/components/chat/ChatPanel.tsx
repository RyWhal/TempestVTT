import React, { useState, useRef, useEffect } from 'react';
import { Send, Crown, MessageSquare } from 'lucide-react';
import { useChat } from '../../hooks/useChat';
import { useSessionStore, useIsGM } from '../../stores/sessionStore';
import { Button } from '../shared/Button';
import { useToast } from '../shared/Toast';
import { EmptyState } from '../shared/EmptyState';
import { usePlayerAccent } from '../../hooks/usePlayerAccents';
import { useCharacters } from '../../hooks/useCharacters';
import { useDiceSettingsStore } from '../../stores/diceSettingsStore';
import { shouldReduceMotion } from '../../stores/motionStore';
import { linkify } from '../../lib/linkify';
import { parseRollCommand } from '../../lib/rollCommand';

/** How close to the end counts as reading the newest message. */
const NEAR_END_PX = 120;
const MAX_MESSAGE_LENGTH = 2000;

const MessageText: React.FC<{ text: string }> = ({ text }) => (
  <>
    {linkify(text).map((part, index) => part.href ? (
      <a key={index} href={part.href} target="_blank" rel="noopener noreferrer" className="text-blue-300 underline hover:text-blue-200">
        {part.text}
      </a>
    ) : <React.Fragment key={index}>{part.text}</React.Fragment>)}
  </>
);

/** A player's name in the colour they picked, so a busy chat is easy to scan. */
const ChatAuthor: React.FC<{ username: string; isGmAnnouncement: boolean }> = ({ username, isGmAnnouncement }) => {
  const accent = usePlayerAccent(username);
  return (
    <span
      className={`font-medium text-sm ${isGmAnnouncement ? 'text-yellow-400' : ''}`}
      style={isGmAnnouncement ? undefined : { color: accent }}
    >
      {username}
    </span>
  );
};

export const ChatPanel: React.FC = () => {
  const { messages, sendMessage, rollDice, markAsRead } = useChat();
  const { myCharacter } = useCharacters();
  const showDiceAnimations = useDiceSettingsStore((state) => state.showDiceAnimations);
  const currentUser = useSessionStore((state) => state.currentUser);
  const isGM = useIsGM();
  const { showToast } = useToast();

  const [newMessage, setNewMessage] = useState('');
  const [isGmAnnouncement, setIsGmAnnouncement] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const isAtEnd = useRef(true);
  const [now, setNow] = useState(() => Date.now());

  // "2m ago" has to keep counting while nobody is talking.
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  // Follow new messages, unless someone has scrolled up to read older ones.
  const lastMessage = messages[messages.length - 1];
  const wroteLast = lastMessage?.username === currentUser?.username;
  const hasScrolled = useRef(false);
  useEffect(() => {
    markAsRead();
    setNow(Date.now());
    const list = listRef.current;
    if (!list || (!isAtEnd.current && !wroteLast)) return;
    const behavior = hasScrolled.current && !shouldReduceMotion() ? 'smooth' : 'auto';
    list.scrollTo?.({ top: list.scrollHeight, behavior });
    hasScrolled.current = messages.length > 0;
  }, [messages, wroteLast, markAsRead]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newMessage.trim() || isSending) return;

    const roll = parseRollCommand(newMessage);
    if (roll && 'error' in roll) {
      showToast(roll.error, 'info');
      return;
    }

    setIsSending(true);
    if (roll) {
      const rolled = await rollDice(roll.expression, { mode: roll.mode, characterName: myCharacter?.name });
      if (!rolled.success) showToast(rolled.error || 'Failed to roll dice', 'error');
      else {
        setNewMessage('');
        // With 3D dice on, the table shows the result.
        if (!showDiceAnimations) showToast(`${roll.expression} = ${rolled.results?.total}`, 'info');
      }
      setIsSending(false);
      return;
    }
    const result = await sendMessage(newMessage, isGmAnnouncement);
    if (result.success) {
      setNewMessage('');
    } else {
      // Keep the draft so a dropped connection does not eat the message.
      showToast(result.error || 'Message failed to send', 'error');
    }
    setIsSending(false);
  };

  const formatTime = (dateString: string) => {
    const date = new Date(dateString);
    const diff = now - date.getTime();
    const minutes = Math.floor(diff / 60000);

    if (minutes < 1) return 'now';
    if (minutes < 60) return `${minutes}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    return date.toLocaleDateString();
  };

  return (
    <div className="h-full flex flex-col">
      {/* Messages */}
      <div
        ref={listRef}
        role="log"
        aria-label="Chat messages"
        onScroll={({ currentTarget: list }) => {
          isAtEnd.current = list.scrollHeight - list.scrollTop - list.clientHeight < NEAR_END_PX;
        }}
        className="flex-1 overflow-y-auto p-4 space-y-3"
      >
        {messages.length === 0 ? (
          <EmptyState
            icon={<MessageSquare className="h-5 w-5" />}
            title="No messages yet"
            hint="Say hello, set the scene, or plot something behind the GM's back."
            className="py-8"
          />
        ) : (
          messages.map((msg) => {
            const isOwn = msg.username === currentUser?.username;

            return (
              <div
                key={msg.id}
                className={`
                  ${msg.isGmAnnouncement
                    ? 'bg-yellow-900/20 border-l-4 border-yellow-600 pl-3'
                    : ''
                  }
                `}
              >
                <div className="flex items-baseline gap-2">
                  {msg.isGmAnnouncement && (
                    <Crown className="w-3 h-3 text-yellow-500 flex-shrink-0" />
                  )}
                  <ChatAuthor username={msg.username} isGmAnnouncement={msg.isGmAnnouncement} />
                  {isOwn && <span className="text-[10px] uppercase tracking-wide text-slate-500">you</span>}
                  <span className="text-xs text-slate-500" title={new Date(msg.createdAt).toLocaleString()}>
                    {formatTime(msg.createdAt)}
                  </span>
                </div>
                <p
                  className={`
                    text-sm mt-1 whitespace-pre-wrap break-words
                    ${msg.isGmAnnouncement ? 'text-yellow-100 italic' : 'text-slate-100'}
                  `}
                >
                  <MessageText text={msg.message} />
                </p>
              </div>
            );
          })
        )}
      </div>

      {/* Input */}
      <form onSubmit={handleSubmit} className="p-4 border-t border-slate-700">
        {isGM && (
          <label className="flex items-center gap-2 mb-2 text-sm text-slate-400 cursor-pointer">
            <input
              type="checkbox"
              checked={isGmAnnouncement}
              onChange={(e) => setIsGmAnnouncement(e.target.checked)}
              className="rounded border-slate-600 bg-slate-800 text-yellow-500 focus:ring-yellow-500"
            />
            <Crown className="w-3 h-3" />
            Send as GM announcement
          </label>
        )}

        <div className="flex gap-2">
          <input
            type="text"
            value={newMessage}
            onChange={(e) => setNewMessage(e.target.value)}
            placeholder="Message, or /roll 2d6+3"
            aria-label="Message"
            maxLength={MAX_MESSAGE_LENGTH}
            className="min-w-0 flex-1 px-3 py-2 bg-slate-800 border border-slate-600 rounded-lg text-slate-100 placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-tempest-400"
          />
          <Button
            type="submit"
            variant="primary"
            disabled={!newMessage.trim() || isSending}
            aria-label="Send"
          >
            <Send className="w-4 h-4" />
          </Button>
        </div>
      </form>
    </div>
  );
};
