+++
title = "Chromatic adaptation"
date = 2026-11-11T22:00:00+08:00
draft = false
type = "colour"
layout = "cat-index"
variant = "en"
+++

Given a source white and a target white, a chromatic adaptation transform (CAT) predicts the corresponding-colour tristimulus values: a transform usually maps `XYZ` into cone responses, scales each channel by the white-point ratio, and maps back to `XYZ`. XYZ Scaling operates directly on XYZ.

Each entry page provides the matrix, effective cone spectral sensitivities and white-point conversion; the unified formulation, degree of adaptation `D`, and one-step versus two-step forms are covered in [Basic problems](/en/cat/basis/). Choose two transforms and a pair of white points below. ΔE00 beside the results measures the difference between their predictions. Judging accuracy requires corresponding-colour observations.
