import {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Clock,
  Compass,
  FileText,
  GraduationCap,
  HeartHandshake,
  LayoutGrid,
  Lock,
  LogIn,
  PlayCircle,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  UserCheck,
  Video,
} from "lucide-react";

export function FrateliEmblem({ size = 20 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H19v20H6.5a2.5 2.5 0 0 1 0-5H19" />
      <path d="M9 7h6" />
      <path d="M9 11h4" />
    </svg>
  );
}

export function NousStageIcon({
  stage,
  size = 18,
}: {
  stage: number;
  size?: number;
}) {
  const props = { size, strokeWidth: 1.75, "aria-hidden": true as const };
  switch (stage) {
    case 1:
      return <Compass {...props} />;
    case 2:
      return <PlayCircle {...props} />;
    case 3:
      return <BookOpen {...props} />;
    case 4:
      return <CheckSquare {...props} />;
    case 5:
      return <Target {...props} />;
    case 6:
      return <HeartHandshake {...props} />;
    default:
      return <FileText {...props} />;
  }
}

export {
  ArrowRight,
  Award,
  BookOpen,
  CheckCircle2,
  CheckSquare,
  Clock,
  Compass,
  FileText,
  GraduationCap,
  HeartHandshake,
  LayoutGrid,
  Lock,
  LogIn,
  PlayCircle,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  UserCheck,
  Video,
};
