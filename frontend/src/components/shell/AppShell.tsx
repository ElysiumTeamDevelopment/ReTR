import { useUiStore } from "../../store/ui";
import { ProjectPanel } from "../panels/ProjectPanel";
import { SearchPanel } from "../panels/SearchPanel";
import { ItemsTable } from "../table/ItemsTable";
import { TabBar } from "../tabs/TabBar";
import { ActivityBar } from "./ActivityBar";
import { MenuBar } from "./MenuBar";
import { StatusBar } from "./StatusBar";
import { ToolsBar } from "./ToolsBar";
import { TopBar } from "./TopBar";

export function AppShell() {
  const leftPanel = useUiStore((s) => s.leftPanel);
  return (
    <div className="app-shell">
      <MenuBar />
      <div className="shell-main">
        <ActivityBar />
        {leftPanel === "search" && <SearchPanel />}
        {leftPanel === "project" && <ProjectPanel />}
        <main className="shell-content">
          <TabBar />
          <TopBar />
          <ToolsBar />
          <ItemsTable />
        </main>
      </div>
      <StatusBar />
    </div>
  );
}
