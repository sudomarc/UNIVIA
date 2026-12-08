import workspace from "@/components/schools/SchoolWorkspace.module.css";
import shell from "@/components/schools/SchoolShell.module.css";

export default function SchoolLoading() {
  return (
    <main className={workspace.page} aria-busy="true" aria-live="polite">
      <div className={workspace.pageHeader}>
        <div className={workspace.pageIntro}>
          <div className={shell.loadingEyebrow} />
          <div className={shell.loadingTitle} />
          <div className={shell.loadingLead} />
        </div>
      </div>
      <div className={shell.loadingGrid}>
        <div className={shell.loadingPanel} />
        <div className={shell.loadingPanel} />
        <div className={shell.loadingPanel} />
      </div>
    </main>
  );
}
