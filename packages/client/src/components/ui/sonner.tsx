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
            'group toast group-[.toaster]:bg-white group-[.toaster]:text-gray-950 group-[.toaster]:border-gray-200 group-[.toaster]:shadow-lg ',
          description: 'group-[.toast]:text-gray-500 ',
          actionButton: 'group-[.toast]:bg-gray-900 group-[.toast]:text-gray-50 font-medium ',
          cancelButton: 'group-[.toast]:bg-gray-100 group-[.toast]:text-gray-500 font-medium ',
        },
      }}
      {...props}
    />
  );
};

export { Toaster };
