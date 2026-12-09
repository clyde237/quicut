import { useState } from "react";
import { EditorLayout } from "./components/EditorLayout";
import { ProjectHub } from "./components/ProjectHub";
import type { ProjectRecord } from "./types/timeline";

export function App() {
  const [activeProject, setActiveProject] = useState<ProjectRecord | null>(null);

  if (!activeProject) {
    return <ProjectHub onOpenProject={(project) => setActiveProject(project)} />;
  }

  return (
    <EditorLayout
      key={activeProject.id}
      project={activeProject}
      onBack={() => setActiveProject(null)}
    />
  );
}

export default App;
