import { useState, type ComponentProps } from "react";
import { Dialog } from "radix-ui";
import { Menu, X } from "lucide-react";
import { Sidebar } from "~/components/sidebar";
import { Button } from "~/components/ui/button";

export function MobileNavigation(props: ComponentProps<typeof Sidebar>) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button variant="ghost" size="icon" aria-label="Open navigation">
          <Menu className="size-4" />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/30" />
        <Dialog.Content
          className="fixed inset-y-0 left-0 z-50 w-56 overflow-y-auto bg-sidebar"
          onClick={(event) => {
            if (event.target instanceof Element && event.target.closest("a"))
              setOpen(false);
          }}
        >
          <Dialog.Title className="sr-only">Navigation</Dialog.Title>
          <Dialog.Description className="sr-only">
            Courses, dashboard, and account navigation.
          </Dialog.Description>
          <Dialog.Close asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-1 top-2"
              aria-label="Close navigation"
            >
              <X className="size-4" />
            </Button>
          </Dialog.Close>
          <Sidebar {...props} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
