import React from 'react';
import { useLocation, useSearchParams } from 'react-router-dom';
import { PlaySession } from './PlaySession';
import { PlayEntryHub } from './PlayEntryHub';
import { PlayAutoJoinGate } from './PlayAutoJoinGate';
import { useSessionStore } from '../../stores/sessionStore';
import { inviteCodeFromHash } from '../../lib/sessionCode';

export const PlayRoute: React.FC = () => {
  const [searchParams] = useSearchParams();
  const { hash } = useLocation();
  const session = useSessionStore((state) => state.session);
  const currentUser = useSessionStore((state) => state.currentUser);
  const autoJoinCode = searchParams.get('code');
  const autoJoinUsername = searchParams.get('username');
  const shouldAutoJoin =
    searchParams.get('autojoin') === '1' &&
    Boolean(autoJoinCode) &&
    Boolean(autoJoinUsername);
  const hasActiveAutoJoinTarget =
    shouldAutoJoin &&
    Boolean(session?.code) &&
    Boolean(currentUser?.username) &&
    session?.code.toUpperCase() === autoJoinCode?.toUpperCase() &&
    currentUser?.username === autoJoinUsername;

  if (shouldAutoJoin && !hasActiveAutoJoinTarget) {
    return <PlayAutoJoinGate />;
  }

  // An invite to another table wins over the table this browser was last at.
  const invitedTo = searchParams.get('mode') === 'join' ? inviteCodeFromHash(hash) : null;
  const isInvitedElsewhere = Boolean(invitedTo && session?.code && session.code.toUpperCase() !== invitedTo);

  if (!session || !currentUser || isInvitedElsewhere) {
    return <PlayEntryHub />;
  }

  return <PlaySession />;
};
