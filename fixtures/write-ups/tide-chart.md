---
title: Tide Chart
link: https://tide-chart.example
date: 2025-06
stack: [TypeScript, React, D3, Vite]
---

# Tide Chart

A tide table for small harbours, built for a sailing club in my spare time.

## What I built

- Built a chart library of 42 components for tide curves, moon phases and wind arrows.
- Cut the first load from 1.8 MB to 240 KB by drawing the curves in SVG.
- Wrote 310 commits over 8 months, from November 2024 to June 2025.

## What I learned

- Plain SVG beats a canvas library when the chart has fewer than 500 points.
