/** Built-in example patterns ("Exemples" menu). Shown in French. */
import { SAMPLE_PATTERN } from "./samplePattern";

export interface Example {
  id: string;
  title: string;
  pattern: string;
}

export const EXAMPLES: readonly Example[] = [
  { id: "boule", title: "Boule", pattern: SAMPLE_PATTERN },
  {
    id: "oeuf",
    title: "Œuf",
    pattern: `# Œuf : augmentations rapides en bas, diminutions lentes en haut
1: cm 6
2: 6 aug
3: (1 ms, 1 aug)*6
4: (2 ms, 1 aug)*6
5-8: 24 ms
9: (6 ms, 1 dim)*3
10: 21 ms
11: (5 ms, 1 dim)*3
12: 18 ms
13: (4 ms, 1 dim)*3
14: (3 ms, 1 dim)*3
15: (2 ms, 1 dim)*3
16: (1 ms, 1 dim)*3
`,
  },
  {
    id: "cone",
    title: "Cône",
    pattern: `# Cône : 3 augmentations un rang sur deux
1: cm 6
2: (1 ms, 1 aug)*3
3: 9 ms
4: (2 ms, 1 aug)*3
5: 12 ms
6: (3 ms, 1 aug)*3
7: 15 ms
8: (4 ms, 1 aug)*3
9: 18 ms
10: (5 ms, 1 aug)*3
11: 21 ms
12: (6 ms, 1 aug)*3
`,
  },
  {
    id: "tasse",
    title: "Tasse",
    pattern: `# Tasse : fond plat puis bord droit
1: cm 6
2: 6 aug
3: (1 ms, 1 aug)*6
4: (2 ms, 1 aug)*6
5-12: 24 ms
`,
  },
  {
    id: "bol",
    title: "Bol",
    pattern: `# Bol : les augmentations s'espacent, le bord remonte en douceur
1: cm 6
2: 6 aug
3: (1 ms, 1 aug)*6
4: (2 ms, 1 aug)*6
5: (3 ms, 1 aug)*6
6: 30 ms
7: (4 ms, 1 aug)*6
8-9: 36 ms
10: (5 ms, 1 aug)*6
11-12: 42 ms
`,
  },
  {
    id: "champignon",
    title: "Chapeau de champignon",
    pattern: `# Chapeau de champignon : dôme, bord évasé, rentré dessous
1: cm 6
2: 6 aug
3: (1 ms, 1 aug)*6
4: (2 ms, 1 aug)*6
5: (3 ms, 1 aug)*6
6-8: 30 ms
9: (4 ms, 1 aug)*6
10: 36 ms
11: (4 ms, 1 dim)*6
12: (3 ms, 1 dim)*6
13: (2 ms, 1 dim)*6
`,
  },
  {
    id: "disque",
    title: "Disque plat",
    pattern: `# Disque plat : 6 augmentations par rang
1: cm 6
2: 6 aug
3: (1 ms, 1 aug)*6
4: (2 ms, 1 aug)*6
5: (3 ms, 1 aug)*6
6: (4 ms, 1 aug)*6
`,
  },
  {
    id: "ondule",
    title: "Disque ondulé",
    pattern: `# Trop d'augmentations : le cercle ondule
1: cm 6
2: 6 aug
3: 12 aug
4: (1 ms, 1 aug)*12
5: 36 aug
`,
  },
];
