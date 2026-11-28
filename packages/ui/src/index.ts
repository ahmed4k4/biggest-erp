/**
 * @biggest/ui — public surface.
 *
 * Import from the package root in app code:
 *   import { Button, Card, Reveal } from "@biggest/ui";
 *
 * Only this file is part of the contract; internal file paths are not.
 */

/* ---------------------------------------------------------------- utilities */
export { cn } from "./lib/cn";

/* ------------------------------------------------------------------- brand */
export { Wordmark, type WordmarkProps } from "./brand/Wordmark";

/* ------------------------------------------------------------------- icons */
export {
  ChevronRight,
  ChevronLeft,
  ChevronDown,
  ArrowRight,
  Check,
  Plus,
  Minus,
  X,
  Search,
  Menu,
  Bag,
  Sun,
  Moon,
  Globe,
  Alert,
  Info,
  Spark,
  HornMark,
  TrendUp,
  TrendDown,
  type IconProps,
} from "./icons";

/* -------------------------------------------------------------- primitives */
export { Button, buttonVariants, type ButtonProps } from "./primitives/Button";
export { IconButton, type IconButtonProps } from "./primitives/IconButton";
export { Input, type InputProps } from "./primitives/Input";
export { Textarea, type TextareaProps } from "./primitives/Textarea";
export { Select, type SelectProps, type SelectOption } from "./primitives/Select";
export { Checkbox, type CheckboxProps } from "./primitives/Checkbox";
export { Switch, type SwitchProps } from "./primitives/Switch";
export { RadioGroup, type RadioGroupProps, type RadioOption } from "./primitives/RadioGroup";
export { Badge, badgeVariants, type BadgeProps } from "./primitives/Badge";
export { Chip, type ChipProps } from "./primitives/Chip";
export {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardBody,
  CardFooter,
  CardMeta,
  type CardProps,
} from "./primitives/Card";
export { Surface, type SurfaceProps } from "./primitives/Surface";
export { Divider, type DividerProps } from "./primitives/Divider";
export { Tooltip, TooltipProvider, type TooltipProps } from "./primitives/Tooltip";
export { Popover, type PopoverProps } from "./primitives/Popover";
export { Dialog, DialogClose, type DialogProps } from "./primitives/Dialog";
export { Drawer, Sheet, type DrawerProps, type DrawerSide } from "./primitives/Drawer";
export { Tabs, TabPanel, type TabsProps, type TabItem } from "./primitives/Tabs";
export { Accordion, type AccordionProps, type AccordionItemData } from "./primitives/Accordion";
export {
  TableWrapper,
  Table,
  TableHead,
  TableBody,
  TableFooter,
  TableRow,
  TableHeaderCell,
  TableCell,
  TableCaption,
} from "./primitives/Table";
export { Pagination, type PaginationProps } from "./primitives/Pagination";
export { Skeleton, SkeletonText, type SkeletonProps } from "./primitives/Skeleton";
export { Spinner, type SpinnerProps } from "./primitives/Spinner";
export { EmptyState, type EmptyStateProps } from "./primitives/EmptyState";
export { ErrorState, type ErrorStateProps } from "./primitives/ErrorState";
export { ToastProvider, useToast, type ToastItem, type ToastTone } from "./primitives/Toast";
export { Avatar, AvatarGroup, type AvatarProps, type AvatarGroupProps } from "./primitives/Avatar";
export { Progress, type ProgressProps } from "./primitives/Progress";
export { Stat, type StatProps } from "./primitives/Stat";
export { Breadcrumbs, type BreadcrumbsProps, type Crumb } from "./primitives/Breadcrumbs";
export {
  CommandPalette,
  type CommandPaletteProps,
  type CommandItem,
} from "./primitives/CommandPalette";

/* ---------------------------------------------------------------- motion */
export { useReducedMotion, useInView, usePointerFine } from "./motion/useMotion";
export { Reveal, Stagger, type RevealProps, type StaggerProps } from "./motion/Reveal";
export { Marquee, type MarqueeProps } from "./motion/Marquee";
export { Parallax, type ParallaxProps } from "./motion/Parallax";
export { PageTransition, type PageTransitionProps } from "./motion/PageTransition";
export { CountUp, type CountUpProps } from "./motion/CountUp";
export { Magnetic, type MagneticProps } from "./motion/Magnetic";
