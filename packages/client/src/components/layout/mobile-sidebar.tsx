import { lazy, Suspense, useState, type JSX } from 'react';
import { MenuIcon } from 'lucide-react';
import { useAfterPageLoad } from '../../hooks/use-after-page-load.js';
import { AGENT_FEEDBACK_LIMIT, useNewAgentFeedbackCount } from '../../hooks/use-agent-feedback.js';
import { usePayrollRole } from '../../hooks/use-payroll-role.js';
import { useSessionViewer } from '../../hooks/use-viewer.js';
import { useWorkspaceFeatures } from '../../hooks/use-workspace-features.js';
import { direction, t } from '../../i18n/index.js';
import { Sheet, SheetContent, SheetTrigger } from '../ui/sheet.js';
import { Nav } from './nav.js';
import { newFeedbackLabel, sidelinksFor, type SideLink } from './sidelinks.js';

// Loaded when first opened: it brings the form and date-picker stack, which would otherwise be in
// the first bundle every screen loads.
const UniformFormatFilesDownloadModal = lazy(() =>
  import('../common/modals/uniform-format-files-modal.js').then(m => ({
    default: m.UniformFormatFilesDownloadModal,
  })),
);

export function MobileSidebar(): JSX.Element {
  const [open, setOpen] = useState(false);
  const { viewer } = useSessionViewer();
  const { role } = usePayrollRole();
  const { features } = useWorkspaceFeatures();
  const pageLoaded = useAfterPageLoad();
  const newAgentFeedback = useNewAgentFeedbackCount({
    pause: viewer?.isSuperAdmin !== true || !pageLoaded,
  });
  const [uniformFormatModalOpen, setUniformFormatModalOpen] = useState(false);

  // Create enhanced sidelinks with modal actions
  const enhancedSidelinks: SideLink[] = sidelinksFor(
    viewer,
    newFeedbackLabel(newAgentFeedback, AGENT_FEEDBACK_LIMIT),
    role,
    features,
  ).map(link => {
    if (link.sub) {
      return {
        ...link,
        sub: link.sub.map(sublink => {
          // Handle the Generate Uniform Files action
          if (sublink.actionId === 'uniform-format-files') {
            return {
              ...sublink,
              action: () => {
                setOpen(false); // Close mobile sidebar first
                setUniformFormatModalOpen(true);
              },
            };
          }
          return sublink;
        }),
      };
    }
    return link;
  });

  return (
    <>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger asChild>
          <MenuIcon />
        </SheetTrigger>
        <SheetContent side={direction === 'rtl' ? 'right' : 'left'} className="px-0!">
          <div className="space-y-4 py-4">
            <div className="px-3 py-2">
              <h2 className="mb-2 px-4 text-lg font-semibold tracking-tight">{t('Overview')}</h2>
              <div className="space-y-1">
                <Nav
                  isCollapsed={false}
                  links={enhancedSidelinks}
                  closeNav={() => setOpen(false)}
                />
              </div>
            </div>
          </div>
        </SheetContent>
      </Sheet>

      {/* Controlled modal */}
      {uniformFormatModalOpen && (
        <Suspense fallback={null}>
          <UniformFormatFilesDownloadModal
            open={uniformFormatModalOpen}
            onOpenChange={setUniformFormatModalOpen}
          />
        </Suspense>
      )}
    </>
  );
}
