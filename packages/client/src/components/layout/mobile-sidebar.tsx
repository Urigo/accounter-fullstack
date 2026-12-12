import { lazy, Suspense, useState, type JSX } from 'react';
import { MenuIcon } from 'lucide-react';
<<<<<<< HEAD
import { usePayrollRole } from '../../hooks/use-payroll-role.js';
=======
import { AGENT_FEEDBACK_LIMIT, useNewAgentFeedbackCount } from '../../hooks/use-agent-feedback.js';
>>>>>>> origin/main
import { useSessionViewer } from '../../hooks/use-viewer.js';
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
<<<<<<< HEAD
  const { role } = usePayrollRole();
  const [uniformFormatModalOpen, setUniformFormatModalOpen] = useState(false);

  // Create enhanced sidelinks with modal actions
  const enhancedSidelinks: SideLink[] = sidelinksFor(viewer, role).map(link => {
=======
  const newAgentFeedback = useNewAgentFeedbackCount({ pause: viewer?.isSuperAdmin !== true });
  const [uniformFormatModalOpen, setUniformFormatModalOpen] = useState(false);

  // Create enhanced sidelinks with modal actions
  const enhancedSidelinks: SideLink[] = sidelinksFor(
    viewer,
    newFeedbackLabel(newAgentFeedback, AGENT_FEEDBACK_LIMIT),
  ).map(link => {
>>>>>>> origin/main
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
        <SheetContent side="left" className="px-0!">
          <div className="space-y-4 py-4">
            <div className="px-3 py-2">
              <h2 className="mb-2 px-4 text-lg font-semibold tracking-tight">Overview</h2>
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
