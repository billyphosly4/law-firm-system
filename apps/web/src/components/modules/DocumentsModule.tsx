import { DocumentPanel } from './DocumentPanel';

export function DocumentsModule() {
  return (
    <div className="animate-rise space-y-5">
      <DocumentPanel
        title="Document vault"
        description="Firm-wide and matter-scoped files. Downloads are issued as short-lived signed URLs; uploads go directly to private storage through a single-path ticket."
      />
    </div>
  );
}
