import { lazy, Suspense, useState, type JSX } from 'react';
import { ChevronLeft } from 'lucide-react';
<<<<<<< HEAD
import { usePayrollRole } from '../../hooks/use-payroll-role.js';
=======
import { AGENT_FEEDBACK_LIMIT, useNewAgentFeedbackCount } from '../../hooks/use-agent-feedback.js';
>>>>>>> origin/main
import { useSidebar } from '../../hooks/use-sidebar.js';
import { useSessionViewer } from '../../hooks/use-viewer.js';
import { cn } from '../../lib/utils.js';
import { Nav } from './nav.js';
import { newFeedbackLabel, sidelinksFor, type SideLink } from './sidelinks.js';

// Loaded when first opened: it brings the form and date-picker stack, which would otherwise be in
// the first bundle every screen loads.
const UniformFormatFilesDownloadModal = lazy(() =>
  import('../common/modals/uniform-format-files-modal.js').then(m => ({
    default: m.UniformFormatFilesDownloadModal,
  })),
);

type SidebarProps = {
  className?: string;
};

export function Sidebar({ className }: SidebarProps): JSX.Element {
  const { isMinimized, toggle } = useSidebar();
  const { viewer } = useSessionViewer();
<<<<<<< HEAD
  const { role } = usePayrollRole();
=======
  const newAgentFeedback = useNewAgentFeedbackCount({ pause: viewer?.isSuperAdmin !== true });
>>>>>>> origin/main
  const [status, setStatus] = useState(false);
  const [uniformFormatModalOpen, setUniformFormatModalOpen] = useState(false);

  const handleToggle = (): void => {
    setStatus(true);
    toggle();
    setTimeout(() => setStatus(false), 300);
  };

  // Create enhanced sidelinks with modal actions
<<<<<<< HEAD
  const enhancedSidelinks: SideLink[] = sidelinksFor(viewer, role).map(link => {
=======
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
      <nav
        className={cn(
          'relative hidden h-screen flex-none border-r z-10 pt-10 md:block bg-white print:hidden',
          status && 'duration-300',
          isMinimized ? 'w-[72px]' : 'w-[240px]',
          className,
        )}
      >
        <ChevronLeft
          className={cn(
            'absolute -right-3 top-20 cursor-pointer bg-gray-300 border-black/75 rounded-full border text-3xl text-foreground',
            isMinimized && 'rotate-180',
          )}
          onClick={handleToggle}
        />
        <div className="px-3 py-2">
          <div className="mt-3 space-y-1">
            <Nav links={enhancedSidelinks} isCollapsed={isMinimized} closeNav={handleToggle} />
          </div>
        </div>
      </nav>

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
