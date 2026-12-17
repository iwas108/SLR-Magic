'use client';

import { useEffect, useState } from 'react';
import type { ModelProfile } from '@slr-magic/contracts';
import {
  DEFAULT_CRITIC_LOOP_CONFIG,
  type PromptLabCandidateVersion,
} from '@/domain/prompt-lab/critic-loop-policy';
import type { GroundTruthDataset, GroundTruthStage } from '@/domain/prompt-lab/ground-truth-types';
import type { GroundTruthSplitMode } from '@/domain/prompt-lab/prompt-lab-evaluator';

export function usePromptLabWorkspacePanelState({
  datasets,
  modelProfiles,
  activeCandidate,
}: {
  readonly datasets: readonly GroundTruthDataset[];
  readonly modelProfiles: readonly ModelProfile[];
  readonly activeCandidate: PromptLabCandidateVersion | null;
}) {
  const [expName, setExpName] = useState('');
  const [expStage, setExpStage] = useState<GroundTruthStage>('STAGE_1');
  const [expDatasetId, setExpDatasetId] = useState(datasets[0]?.id ?? '');
  const [evalProfileId, setEvalProfileId] = useState(modelProfiles[0]?.id ?? '');
  const [criticProfileId, setCriticProfileId] = useState('');
  const [candLabel, setCandLabel] = useState('');
  const [sysPrompt, setSysPrompt] = useState(activeCandidate?.systemPrompt ?? '');
  const [usrPrompt, setUsrPrompt] = useState(activeCandidate?.userPrompt ?? '');
  const [maxIterations, setMaxIterations] = useState(DEFAULT_CRITIC_LOOP_CONFIG.maxIterations);
  const [sampleLimit, setSampleLimit] = useState('');
  const [targetRecall, setTargetRecall] = useState(DEFAULT_CRITIC_LOOP_CONFIG.targetRecall);
  const [targetF1, setTargetF1] = useState(DEFAULT_CRITIC_LOOP_CONFIG.targetF1);
  const [allowRecallRegression, setAllowRecallRegression] = useState(false);
  const [promoteNote, setPromoteNote] = useState('');
  const [bumpKind, setBumpKind] = useState<'patch' | 'minor' | 'major'>('minor');
  const [splitMode, setSplitMode] = useState<GroundTruthSplitMode>('ALL');
  const [confirmDeleteExp, setConfirmDeleteExp] = useState(false);
  const [subTab, setSubTab] = useState<'editor' | 'diff'>('editor');

  const stageDatasets = datasets.filter((d) => d.stage === expStage);

  useEffect(() => {
    const validIds = stageDatasets.map((d) => d.id);
    if (validIds.length > 0 && !validIds.includes(expDatasetId)) {
      setExpDatasetId(validIds[0]!);
    } else if (validIds.length === 0 && !expDatasetId && datasets[0]) {
      setExpDatasetId(datasets[0].id);
    }
  }, [datasets, stageDatasets, expDatasetId]);

  useEffect(() => {
    if (!evalProfileId && modelProfiles[0]) setEvalProfileId(modelProfiles[0].id);
  }, [modelProfiles, evalProfileId]);

  useEffect(() => {
    if (activeCandidate) {
      setSysPrompt(activeCandidate.systemPrompt);
      setUsrPrompt(activeCandidate.userPrompt);
    }
  }, [activeCandidate]);

  const isDirty = Boolean(
    activeCandidate && (sysPrompt !== activeCandidate.systemPrompt || usrPrompt !== activeCandidate.userPrompt)
  );

  return {
    expName, setExpName,
    expStage, setExpStage,
    expDatasetId, setExpDatasetId,
    stageDatasets,
    evalProfileId, setEvalProfileId,
    criticProfileId, setCriticProfileId,
    candLabel, setCandLabel,
    sysPrompt, setSysPrompt,
    usrPrompt, setUsrPrompt,
    isDirty,
    maxIterations, setMaxIterations,
    sampleLimit, setSampleLimit,
    splitMode, setSplitMode,
    targetRecall, setTargetRecall,
    targetF1, setTargetF1,
    allowRecallRegression, setAllowRecallRegression,
    promoteNote, setPromoteNote,
    bumpKind, setBumpKind,
    confirmDeleteExp, setConfirmDeleteExp,
    subTab, setSubTab,
  };
}
