import React, { Suspense, lazy } from 'react';
import { useAppActions, useAppOverlays } from '../state/AppContext';
import { ErrorBoundary } from './ErrorBoundary';
import { CardSkeleton } from './Skeleton';

const AuthScreen = lazy(() =>
  import('./AuthScreen').then((m) => ({ default: m.AuthScreen })),
);
const ComposerModal = lazy(() =>
  import('./ComposerModal').then((m) => ({ default: m.ComposerModal })),
);
const EditProfileModal = lazy(() =>
  import('./EditProfileModal').then((m) => ({ default: m.EditProfileModal })),
);
const MediaLightbox = lazy(() =>
  import('./MediaLightbox').then((m) => ({ default: m.MediaLightbox })),
);
const ReportModal = lazy(() =>
  import('./ReportModal').then((m) => ({ default: m.ReportModal })),
);
const FilterPostModal = lazy(() =>
  import('./FilterPostModal').then((m) => ({ default: m.FilterPostModal })),
);
const ScheduledPostsModal = lazy(() =>
  import('./ScheduledPostsModal').then((m) => ({ default: m.ScheduledPostsModal })),
);
const DraftsModal = lazy(() =>
  import('./DraftsModal').then((m) => ({ default: m.DraftsModal })),
);
const ShortcutsModal = lazy(() =>
  import('./ShortcutsModal').then((m) => ({ default: m.ShortcutsModal })),
);
const GuestInteractionModal = lazy(() =>
  import('./GuestInteractionModal').then((m) => ({ default: m.GuestInteractionModal })),
);

export const ModalLoadingFallback: React.FC = () => (
  <div className="modal-backdrop">
    <div className="modal-card" style={{ maxWidth: 440 }}>
      <CardSkeleton count={2} variant="card" lines={3} label="Loading dialog" />
    </div>
  </div>
);

const ModalBoundarySlot: React.FC<{
  open: boolean;
  title: string;
  description: string;
  onClose: () => void;
  children: React.ReactNode;
}> = ({ open, title, description, onClose, children }) => {
  if (!open) return null;
  return (
    <ErrorBoundary
      variant="modal"
      title={title}
      description={description}
      resetKeys={[open]}
      onClose={onClose}
    >
      <Suspense fallback={<ModalLoadingFallback />}>{children}</Suspense>
    </ErrorBoundary>
  );
};

const MODAL_UNAFFECTED = 'Your drafts and other views are unaffected.';

export const OverlayModalsHost: React.FC = () => {
  const {
    composer,
    editProfileOpen,
    reportTarget,
    filterPostTarget,
    scheduledModalOpen,
    draftsModalOpen,
    lightbox,
    shortcutsOpen,
    authModalOpen,
    guestInteraction,
  } = useAppOverlays();
  const {
    closeComposer,
    setEditProfileOpen,
    closeReportModal,
    closeFilterPostModal,
    setScheduledModalOpen,
    setDraftsModalOpen,
    closeLightbox,
    setShortcutsOpen,
    setAuthModalOpen,
    closeGuestInteraction,
  } = useAppActions();

  return (
    <>
      <ModalBoundarySlot
        open={composer.open}
        title="Composer could not load"
        description="We couldn’t open the post composer right now. Your other views are unaffected."
        onClose={closeComposer}
      >
        <ComposerModal />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={editProfileOpen}
        title="Edit Profile could not load"
        description={`We couldn’t open the profile editor right now. ${MODAL_UNAFFECTED}`}
        onClose={() => setEditProfileOpen(false)}
      >
        <EditProfileModal />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={Boolean(reportTarget)}
        title="Report dialog could not load"
        description={`We couldn’t open the report form right now. ${MODAL_UNAFFECTED}`}
        onClose={closeReportModal}
      >
        <ReportModal />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={Boolean(filterPostTarget)}
        title="Filter dialog could not load"
        description={`We couldn’t open the post filter dialog right now. ${MODAL_UNAFFECTED}`}
        onClose={closeFilterPostModal}
      >
        <FilterPostModal />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={scheduledModalOpen}
        title="Scheduled Posts could not load"
        description={`We couldn’t open your scheduled posts right now. ${MODAL_UNAFFECTED}`}
        onClose={() => setScheduledModalOpen(false)}
      >
        <ScheduledPostsModal />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={draftsModalOpen}
        title="Drafts could not load"
        description="We couldn’t open your drafts right now. Your active workspace is unaffected."
        onClose={() => setDraftsModalOpen(false)}
      >
        <DraftsModal />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={Boolean(lightbox)}
        title="Media viewer could not load"
        description={`We couldn’t display this media right now. ${MODAL_UNAFFECTED}`}
        onClose={closeLightbox}
      >
        <MediaLightbox />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={shortcutsOpen}
        title="Keyboard Shortcuts could not load"
        description={`We couldn’t open the shortcuts guide right now. ${MODAL_UNAFFECTED}`}
        onClose={() => setShortcutsOpen(false)}
      >
        <ShortcutsModal />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={authModalOpen}
        title="Sign in could not load"
        description="We couldn’t open the account sign-in dialog right now. Your current session is unaffected."
        onClose={() => setAuthModalOpen(false)}
      >
        <AuthScreen isModal />
      </ModalBoundarySlot>
      <ModalBoundarySlot
        open={Boolean(guestInteraction)}
        title="Interaction dialog could not load"
        description="We couldn’t open the sign-in and remote interaction dialog right now. Your timeline is unaffected."
        onClose={closeGuestInteraction}
      >
        <GuestInteractionModal />
      </ModalBoundarySlot>
    </>
  );
};
