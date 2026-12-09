import path from 'path';
import fs from 'fs';
import db, { getConfig, PROJECT_ROOT } from '@/lib/db';
import { getPythonExecutablePath } from '@/lib/services/python-path';
import { streamManager } from '@/lib/services/stream-manager';
import { batchStateTracker } from '@/lib/services/batch-state-tracker';
import { runSubprocessStep } from './pipeline/subprocess-runner';
import { runCloudSync, generateCloudLinks } from './pipeline/rclone-sync';
import { stageProjectRepoPdfs } from './pipeline/repo-stager';

export async function runBackgroundExecution(
  steps: string[],
  forceUpdate: boolean = false,
  explicitProjectId?: string
) {
  const pythonExe = getPythonExecutablePath();

  const batchState = batchStateTracker.getState();

  try {
    const activeProjectId = (explicitProjectId || '').trim() || getConfig('ACTIVE_PROJECT_ID', '').trim();
    const project = activeProjectId
      ? (db
          .prepare('SELECT folder_name, gdrive_dest_path, cloud_provider, rclone_remote_name FROM projects WHERE (id = ? OR CAST(id AS TEXT) = CAST(? AS TEXT))')
          .get(activeProjectId, activeProjectId) as
          | { folder_name: string; gdrive_dest_path: string; cloud_provider?: string; rclone_remote_name?: string }
          | undefined)
      : undefined;
    const folderName = (project?.folder_name || '').trim();
    if (!activeProjectId || !project || !folderName) {
      const errMsg = { event: 'error', message: 'Cannot execute batch pipeline: no valid active project or folder_name found.', isTerminal: true };
      batchStateTracker.updateStateFromMsg(errMsg);
      streamManager.broadcast(errMsg);
      return;
    }
    const gdriveDest = project.gdrive_dest_path || 'SLR_Magic/PDFs';

    const rawPdfDir = path.join(PROJECT_ROOT, 'pdf_library', 'raw');
    const pdfRepoDir = path.join(PROJECT_ROOT, 'pdf_library', 'repo', folderName);
    if (!fs.existsSync(rawPdfDir)) fs.mkdirSync(rawPdfDir, { recursive: true });
    if (!fs.existsSync(pdfRepoDir)) fs.mkdirSync(pdfRepoDir, { recursive: true });

    const rclonePath = getConfig('RCLONE_EXECUTABLE_PATH', 'rclone');
    const cloudProvider = project.cloud_provider || 'gdrive';
    const remote = project.rclone_remote_name || (cloudProvider === 'onedrive' ? 'onedrive' : 'gdrive');
    const cloudName = cloudProvider === 'onedrive' ? 'OneDrive' : 'Google Drive';
    const destPath = `${gdriveDest}/${folderName}`;
    const configPath = getConfig('RCLONE_CONFIG_PATH', '');
    const syncMode = getConfig('RCLONE_SYNC_MODE', 'incremental');
    for (let i = 0; i < steps.length; i++) {
      if (batchState.cancelRequested) break;
      const step = steps[i];
      const stepNum = i + 1;
      const totalSteps = steps.length;

      let pythonModule = '';
      if (step === 'scan') {
        pythonModule = 'python_engine.entrypoints.match_cache';
      } else if (step === 'scrape') {
        const msg =
          "Legacy built-in scraper step 'scrape' has been removed. Use the PDF Retrieval Assistant (PDFish) panel to push queues and import verified PDFs.";
        batchStateTracker.updateStateFromMsg({ event: 'log', message: msg });
        streamManager.broadcast({ event: 'log', message: msg });
        continue;
      } else if (step === 'verify') {
        pythonModule = 'python_engine.entrypoints.verify_pdfs';
      } else if (step === 'compress') {
        const msg =
          'Blanket Ghostscript PDF compression has been removed to protect PDF integrity. Originals are copied verbatim before cloud sync; use Oversized PDF Prep for files exceeding your LLM size limit.';
        batchStateTracker.updateStateFromMsg({ event: 'log', message: msg });
        streamManager.broadcast({ event: 'log', message: msg });
        continue;
      } else if (step === 'map_publisher') {
        pythonModule = 'python_engine.entrypoints.map_publisher';
      }

      if (step === 'scan' || step === 'verify' || step === 'map_publisher') {
        await runSubprocessStep(step, pythonExe, pythonModule, PROJECT_ROOT, stepNum, totalSteps, batchState, forceUpdate, activeProjectId);
      }

      else if (step === 'sync') {
        const stepStartMsg = { 
          event: 'step_start', 
          step: 'sync', 
          message: `[${stepNum}/${totalSteps}] Starting ${cloudName} Cloud Sync...` 
        };
        batchStateTracker.updateStateFromMsg(stepStartMsg);
        streamManager.broadcast(stepStartMsg);

        // Stage verified original PDFs verbatim to repository before cloud sync
        try {
          stageProjectRepoPdfs({
            projectId: activeProjectId,
            folderName,
            forceUpdate,
            shouldCancel: () => batchState.cancelRequested,
            onEvent: (evt) => {
              batchStateTracker.updateStateFromMsg(evt);
              streamManager.broadcast(evt);
            },
          });
          if (batchState.cancelRequested) continue;

          const syncStartMsg = { event: 'step_start', step: 'sync', message: 'Syncing Files (Rclone)...' };
          batchStateTracker.updateStateFromMsg(syncStartMsg);
          streamManager.broadcast(syncStartMsg);
        } catch (err: any) {
          batchStateTracker.updateStateFromMsg({ event: 'log', message: `Warning during pre-sync file staging: ${err.message}`, step: 'sync' });
          streamManager.broadcast({ event: 'log', message: `Warning during pre-sync file staging: ${err.message}`, step: 'sync' });
        }

        const syncSuccess = await runCloudSync(
          syncMode,
          pdfRepoDir,
          remote,
          destPath,
          configPath,
          rclonePath,
          cloudName,
          activeProjectId,
          batchState
        );

        if (syncSuccess) {
          const infoMsg = { event: 'info', message: `Sync complete. Creating ${cloudName} links...`, step: 'sync' };
          batchStateTracker.updateStateFromMsg(infoMsg);
          streamManager.broadcast(infoMsg);

          await generateCloudLinks(
            activeProjectId,
            pdfRepoDir,
            remote,
            destPath,
            configPath,
            rclonePath,
            cloudName,
            batchState,
            forceUpdate
          );
        }
      }
    }

    if (batchState.cancelRequested) {
      const cancelMsg = { event: 'error', message: 'Pipeline cancelled by user.', isTerminal: true };
      batchStateTracker.updateStateFromMsg(cancelMsg);
      streamManager.broadcast(cancelMsg);
    } else {
      const finalMsg = { event: 'complete', message: 'All requested batch operations completed.', isTerminal: true };
      batchStateTracker.updateStateFromMsg(finalMsg);
      streamManager.broadcast(finalMsg);
    }

  } catch (err: any) {
    const errorMsg = { event: 'error', message: `Pipeline crash: ${err.message}`, isTerminal: true };
    batchStateTracker.updateStateFromMsg(errorMsg);
    streamManager.broadcast(errorMsg);
  } finally {
    batchState.isExecuting = false;
    batchState.activeChild = null;
    batchState.listeners = [];
    
    // Auto-release the global pipeline lock when execution finishes or crashes
    const { pipelineLock } = require('@/lib/services/pipeline-lock');
    pipelineLock.release();
  }
}
