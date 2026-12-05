export const TAXONOMY_VERSION = 1;

export const FACETS = {
  Task: [
    '3D Reconstruction', '3D Generation', 'Novel View Synthesis', 'Scene Understanding',
    'Editing & Completion', 'Tracking & Localization', 'Simulation & Real-to-Sim', 'Dataset & Benchmark'
  ],
  Representation: [
    'Gaussian Splatting', 'Mesh & Surfaces', 'CAD & B-Rep', 'Point Clouds',
    'Radiance Fields', 'Voxels & Grids', 'Structured Topology', 'Scene Graphs & USD'
  ],
  Method: [
    'Diffusion & Flow Matching', 'Autoregressive Models', 'Foundation Models', 'Generative Video',
    'Multi-view Geometry', 'Depth & Pose Estimation', 'Agents & Tool Use', 'Differentiable Rendering',
    'Optimization & Training', 'Multimodal Learning', 'Systems & Acceleration'
  ],
  Domain: [
    'Robotics & Embodied AI', 'Autonomous Driving', 'Indoor & Spatial AI', 'Engineering & Design',
    'Human & Motion', 'Materials & Appearance', 'Outdoor & Mapping'
  ]
};

const key = value => typeof value === 'string' ? value.normalize('NFKC')
  .trim().toLowerCase().replace(/^#\s*/, '').replace(/[‐‑‒–—]/g, '-') : '';
const canonical = new Map();
const looseKey = value => value.replace(/[-_]+/g, ' ');
const looseCanonical = new Map();
export const TAG_FACET = new Map();
for (const [facet, labels] of Object.entries(FACETS)) {
  for (const label of labels) {
    canonical.set(key(label), label);
    looseCanonical.set(looseKey(key(label)), label);
    TAG_FACET.set(label, facet);
  }
}

const legacyAliases = new Map(Object.entries({
  '3d gaussian splatting': 'Gaussian Splatting', '3dgs': 'Gaussian Splatting', 'gaussian splats': 'Gaussian Splatting',
  'b-rep': 'CAD & B-Rep', brep: 'CAD & B-Rep', cad: 'CAD & B-Rep', 'cad generation': 'CAD & B-Rep',
  'computer-aided design': 'CAD & B-Rep', 'parametric cad': 'CAD & B-Rep',
  'surface reconstruction': 'Mesh & Surfaces', mesh: 'Mesh & Surfaces', 'mesh generation': 'Mesh & Surfaces',
  diffusion: 'Diffusion & Flow Matching', 'diffusion models': 'Diffusion & Flow Matching', 'flow matching': 'Diffusion & Flow Matching',
  nerf: 'Radiance Fields', 'neural radiance fields': 'Radiance Fields',
  'view synthesis': 'Novel View Synthesis', 'neural rendering': 'Novel View Synthesis',
  'video diffusion': 'Generative Video', 'video generation': 'Generative Video',
  '3d scene generation': '3D Generation', '3d generative ai': '3D Generation', 'image-to-3d': '3D Generation',
  'scene reconstruction': '3D Reconstruction', '3d scene reconstruction': '3D Reconstruction',
  'sparse-view reconstruction': '3D Reconstruction', reconstruction: '3D Reconstruction',
  topology: 'Structured Topology', 'topology modeling': 'Structured Topology',
  'multiview geometry': 'Multi-view Geometry', 'multi-view reconstruction': 'Multi-view Geometry',
  'depth estimation': 'Depth & Pose Estimation', 'pose estimation': 'Depth & Pose Estimation',
  'point cloud': 'Point Clouds', lidar: 'Point Clouds', slam: 'Tracking & Localization',
  robotics: 'Robotics & Embodied AI', 'embodied ai': 'Robotics & Embodied AI', 'real-to-sim': 'Simulation & Real-to-Sim',
  'real2sim': 'Simulation & Real-to-Sim', simulation: 'Simulation & Real-to-Sim',
  'ai agents': 'Agents & Tool Use', 'agentic ai': 'Agents & Tool Use', 'llm agents': 'Agents & Tool Use',
  benchmark: 'Dataset & Benchmark', dataset: 'Dataset & Benchmark',
  'spatial ai': 'Indoor & Spatial AI', usd: 'Scene Graphs & USD', openusd: 'Scene Graphs & USD',
  texture: 'Materials & Appearance', texturing: 'Materials & Appearance', 'pbr materials': 'Materials & Appearance',
  autoregressive: 'Autoregressive Models', 'foundation model': 'Foundation Models'
}));

export function selectTags(input, { legacy = false } = {}) {
  if (!Array.isArray(input)) return [];
  const selected = new Set();
  const perFacet = new Map();
  for (const item of input) {
    const value = key(item);
    const tag = canonical.get(value) || (legacy && (
      legacyAliases.get(value) || legacyAliases.get(looseKey(value)) || looseCanonical.get(looseKey(value))
    ));
    if (!tag || selected.has(tag)) continue;
    const facet = TAG_FACET.get(tag);
    const count = perFacet.get(facet) || 0;
    if (count >= 2) continue;
    selected.add(tag);
    perFacet.set(facet, count + 1);
    if (selected.size === 5) break;
  }
  return [...selected];
}
