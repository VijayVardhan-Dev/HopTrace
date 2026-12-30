import type { DetailedHTMLProps, HTMLAttributes, Key, Ref } from "react";

type MdBaseProps<T extends HTMLElement = HTMLElement> = DetailedHTMLProps<
  HTMLAttributes<T>,
  T
> & {
  key?: Key;
  slot?: string;
  part?: string;
  exportparts?: string;
  disabled?: boolean;
  selected?: boolean;
  label?: string;
  type?: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  checked?: boolean;
  indeterminate?: boolean;
  max?: number;
  min?: number;
  open?: boolean;
  quick?: boolean;
  elevated?: boolean;
  removable?: boolean;
  href?: string;
  target?: string;
  popover?: "auto" | "manual";
  popoverTarget?: string;
  popovertarget?: string;
  "aria-label"?: string;
  "aria-pressed"?: boolean | "true" | "false" | "mixed";
  "aria-selected"?: boolean | "true" | "false";
  "aria-modal"?: boolean | "true" | "false";
  "data-status"?: string;
  "data-severity"?: string;
  "data-root-hop"?: boolean;
  "data-active"?: string;
  "data-accent"?: string;
  ref?: Ref<T>;
};

type MdGbButtonProps = MdBaseProps & {
  color?: "filled" | "elevated" | "tonal" | "outlined" | "text";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  square?: boolean;
  softDisabled?: boolean;
};

type MdGbIconButtonProps = MdBaseProps & {
  color?: "filled" | "tonal" | "outlined" | "standard";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
  square?: boolean;
  width?: "default" | "narrow" | "wide";
  softDisabled?: boolean;
};

type MdGbSplitButtonProps = MdBaseProps & {
  color?: "filled" | "tonal" | "elevated" | "outlined";
  size?: "xs" | "sm" | "md" | "lg" | "xl";
};

type MdGbCardProps = MdBaseProps & {
  color?: "elevated" | "filled" | "outlined";
  interactive?: boolean;
};

type MdGbFabProps = MdBaseProps & {
  color?:
    | "primary"
    | "secondary"
    | "tertiary"
    | "primary-container"
    | "secondary-container"
    | "tertiary-container";
  size?: "sm" | "md" | "lg";
};

type MdGbListProps = MdBaseProps & {
  segmented?: boolean;
};

type MdGbListItemProps = MdBaseProps & {
  nonInteractive?: boolean;
  "non-interactive"?: boolean;
};

type MdGbMenuProps = MdBaseProps & {
  color?: "standard" | "vibrant";
};

declare module "react" {
  namespace JSX {
    interface IntrinsicElements {
      // Official 2026 Google M3 Expressive (@material/web/labs/gb/) elements
      "md-gb-button": MdGbButtonProps;
      "md-gb-split-button": MdGbSplitButtonProps;
      "md-gb-icon-button": MdGbIconButtonProps;
      "md-gb-card": MdGbCardProps;
      "md-gb-fab": MdGbFabProps;
      "md-gb-badge": MdBaseProps;
      "md-gb-divider": MdBaseProps;
      "md-gb-icon": MdBaseProps;
      "md-gb-list": MdGbListProps;
      "md-gb-list-item": MdGbListItemProps;
      "md-gb-menu": MdGbMenuProps;
      "md-gb-menu-group": MdBaseProps;
      "md-gb-menu-item": MdBaseProps;

      // Companion official @material/web elements (dialog, textfield, select)
      "md-icon": MdBaseProps;
      "md-divider": MdBaseProps;
      "md-dialog": MdBaseProps & {
        returnValue?: string;
        noFocusTrap?: boolean;
        show?: () => void;
        close?: (returnValue?: string) => void;
      };
      "md-outlined-select": MdBaseProps & {
        value?: string;
        "menu-positioning"?: string;
        "clamp-menu-width"?: boolean;
      };
      "md-select-option": MdBaseProps & {
        value?: string;
        headline?: string;
      };
      "md-outlined-text-field": MdBaseProps & {
        value?: string;
        "supporting-text"?: string;
        "error-text"?: string;
        error?: boolean;
      };
    }
  }
}

export {};
