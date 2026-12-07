import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-none text-[15px] font-medium ring-offset-background transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-ed-brand text-white hover:bg-[#24402F]",
        destructive: "bg-destructive text-destructive-foreground hover:bg-destructive/90",
        outline: "border border-ed-ink bg-transparent text-ed-ink hover:bg-ed-ink hover:text-ed-bg",
        secondary: "border border-ed-line bg-ed-surface2 text-ed-ink hover:border-ed-ink",
        ghost: "text-ed-ink underline-offset-[5px] hover:underline",
        link: "text-ed-brand underline decoration-1 underline-offset-[5px]",
        hero: "bg-ed-brand text-white hover:bg-[#24402F]",
        heroOutline: "border border-white text-white bg-transparent hover:bg-white hover:text-ed-ink",
        glass: "border border-ed-ink bg-transparent text-ed-ink hover:bg-ed-ink hover:text-ed-bg",
        accent: "bg-ed-brand text-white hover:bg-[#24402F]",
      },
      size: {
        default: "h-11 px-5 py-2",
        sm: "h-9 px-3",
        lg: "h-14 px-8 text-[16px]",
        xl: "h-16 px-10 text-[17px]",
        icon: "h-10 w-10",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />;
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
