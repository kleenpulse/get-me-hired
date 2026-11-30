// A fact bank for tests: an invented person, invented companies, .example hosts.

import type { Bank } from '@/core/bank';

export function sampleBank(): Bank {
  return {
    version: 1,
    person: {
      name: 'Ada Okoro',
      email: 'ada@okoro.example',
      phone: '+254 700 000 000',
      place: 'Kenya',
      timeZone: 'UTC+3',
      overlap: 'EU hours and US mornings',
      workStatus: 'Open to remote roles',
      yearsOfExperience: 6,
      links: [{ label: 'GitHub', url: 'https://code.example/ada-okoro', show: 'code.example/ada-okoro' }],
    },
    headlines: ['Frontend engineer'],
    summaries: [{ id: 's_main', text: 'Frontend engineer who ships checkout flows.', factIds: ['f_acme-checkout'] }],
    roles: [
      { id: 'r_acme', employer: 'Acme', title: 'Frontend engineer', start: '2024-09', end: '2025-03', kind: 'employee', stack: ['TypeScript'] },
      { id: 'r_own', employer: 'Self', title: 'Freelance developer', start: '2025-04', end: 'present', kind: 'own', stack: [], link: 'https://ada-okoro.example' },
    ],
    projects: [{ id: 'p_tide-chart', name: 'Tide Chart', tagline: 'Tide tables for small harbours', link: 'https://tide-chart.example', date: '2025-06', stack: ['React'] }],
    facts: [
      {
        id: 'f_acme-checkout',
        parent: 'r_acme',
        text: 'Rebuilt the checkout in Next.js, and failed payments fell by 18%.',
        skills: ['Next.js'],
        numbers: ['18'],
        from: { kind: 'portfolio', ref: 'write-ups/acme-checkout.md' },
        flags: {},
        order: 0,
      },
      {
        id: 'f_tide-components',
        parent: 'p_tide-chart',
        text: 'Built a chart library of 42 components.',
        skills: ['React'],
        numbers: ['42'],
        from: { kind: 'self', ref: 'typed in the app' },
        proof: 'https://code.example/ada-okoro/tide-chart',
        flags: { alwaysShow: true },
        order: 0,
      },
    ],
    skills: [
      { name: 'React', aliases: ['React.js', 'ReactJS'], group: 'framework', factIds: ['f_tide-components'] },
      { name: 'Next.js', aliases: [], group: 'framework', factIds: ['f_acme-checkout'] },
      { name: 'Figma', aliases: [], group: 'tool', factIds: [] },
    ],
    education: [{ school: 'Lakeside University', field: 'Computer science', degree: 'BSc', start: '2015', end: '2019' }],
    awards: [{ text: 'Hack week first prize', year: '2021' }],
    voice: { avoid: ['spearheaded', 'leveraged'], maxChars: 180, samples: ['I build the parts of a product people touch.'] },
  };
}
