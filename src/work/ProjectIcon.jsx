import React from "react";
import { Bug, ClipboardList, CodeXml, Folder, Layers, Rocket, Sparkles, Target } from "lucide-react";

const icons = {
  folder: Folder,
  rocket: Rocket,
  target: Target,
  layers: Layers,
  code: CodeXml,
  clipboard: ClipboardList,
  bug: Bug,
  sparkles: Sparkles,
};

export default function ProjectIcon({ project, size = 16 }) {
  const Icon = Object.hasOwn(icons, project?.icon) ? icons[project.icon] : Folder;
  const color = /^#[\da-f]{6}$/i.test(project?.color) ? project.color : undefined;
  return <Icon size={size} color={color} aria-hidden="true" />;
}
