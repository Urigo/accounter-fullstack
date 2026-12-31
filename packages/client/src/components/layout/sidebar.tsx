import { lazy, Suspense, useState, type JSX } from 'react';
import { ChevronLeft } from 'lucide-react';
import { useAfterPageLoad } from '../../hooks/use-after-page-load.js';
import { AGENT_FEEDBACK_LIMIT, useNewAgentFeedbackCount } from '../../hooks/use-agent-feedback.js';
import { usePayrollRole } from '../../hooks/use-payroll-role.js';
import { useSidebar } from '../../hooks/use-sidebar.js';
import { useSessionViewer } from '../../hooks/use-viewer.js';
import { useWorkspaceFeatures } from '../../hooks/use-workspace-features.js';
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
  const { role } = usePayrollRole();
  const { features } = useWorkspaceFeatures();
  const pageLoaded = useAfterPageLoad();
  const newAgentFeedback = useNewAgentFeedbackCount({
    pause: viewer?.isSuperAdmin !== true || !pageLoaded,
  });
  const [status, setStatus] = useState(false);
  const [uniformFormatModalOpen, setUniformFormatModalOpen] = useState(false);

  const handleToggle = (): void => {
    setStatus(true);
    toggle();
    setTimeout(() => setStatus(false), 300);
  };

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
          'relative hidden h-screen flex-none border-e z-10 pt-10 md:block bg-hc-canvas print:hidden',
          status && 'duration-300',
          isMinimized ? 'w-[72px]' : 'w-[240px]',
          className,
        )}
      >
        <ChevronLeft
          className={cn(
            'absolute -end-3 top-20 cursor-pointer bg-hc-surface border-hc-line-emphasis rounded-full border text-3xl text-foreground',
            isMinimized ? 'rotate-180 rtl:rotate-0' : 'rtl:rotate-180',
          )}
          onClick={handleToggle}
        />
        <div className="px-3 py-2">
          <div className="mt-3 space-y-1">
            <Nav links={enhancedSidelinks} isCollapsed={isMinimized} />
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
