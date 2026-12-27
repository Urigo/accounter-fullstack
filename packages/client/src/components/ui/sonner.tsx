import { useTheme } from 'next-themes';
import { Toaster as Sonner, type ToasterProps } from 'sonner';

const Toaster = ({ ...props }: ToasterProps) => {
  const { theme = 'system' } = useTheme();

  return (
    <Sonner
      theme={theme as ToasterProps['theme']}
      className="toaster group"
      toastOptions={{
        classNames: {
          toast:
            // A modal dialog turns pointer events off on the body, and the toaster is outside it.
            'group toast pointer-events-auto group-[.toaster]:bg-white group-[.toaster]:text-gray-950 group-[.toaster]:border-gray-200 group-[.toaster]:shadow-lg ',
          description: 'group-[.toast]:text-gray-500 ',
          actionButton: 'group-[.toast]:bg-gray-900 group-[.toast]:text-gray-50 font-medium ',
          cancelButton: 'group-[.toast]:bg-gray-100 group-[.toast]:text-gray-500 font-medium ',
        },
      }}
      {...props}
    />
  );
};

/**
 * For the `onPointerDownOutside` of a modal's content: a press on a toast is outside the modal,
 * but it is meant for the toast and must not close the modal under it.
 */
function keepOpenOnToastPress(event: Event): void {
  if (event.target instanceof Element && event.target.closest('[data-sonner-toaster]')) {
    event.preventDefault();
  }
}

export { keepOpenOnToastPress, Toaster };
