-- Replace the analyzer's loudness-and-onset "energy" with reading intensity
-- (src/features/fore/music-intensity.ts). Raw reports in R2 are unchanged.
-- The matching_audio_update trigger rebuilds the index and compact profile.
-- quietReading is cleared so the existing backfill recomputes it.
UPDATE music_profiles SET profile_json=json_remove(json_set(profile_json,'$.audioAnalysis.signal.energy',round(max(0,min(1,
  0.4*COALESCE(json_extract(profile_json,'$.audioAnalysis.semantics.dimensions.arousal'),0.5)
  +0.2*max(0,min(1,json_extract(profile_json,'$.audioAnalysis.loudness.loudnessRangeLu')/18.0))
  +0.12*max(0,min(1,json_extract(profile_json,'$.audioAnalysis.signal.abruptTransitionRate')/0.3))
  +0.12*max(0,min(1,(max(json_extract(profile_json,'$.audioAnalysis.signal.onsetsPerSecond'),0.5)-1.25)/(max(json_extract(profile_json,'$.audioAnalysis.signal.onsetsPerSecond'),0.5)+1.25)*(5.0/3.0)))
  +0.08*max(0,min(1,(json_extract(profile_json,'$.audioAnalysis.signal.spectralCentroidHz')-300)/1100.0))
  +0.08*(CASE json_extract(profile_json,'$.audioAnalysis.semantics.dimensions.ensembleSize') WHEN 'orchestra' THEN 1 WHEN 'chamber' THEN 0.4 WHEN 'solo' THEN 0 ELSE 0.3 END)
)),6)),'$.quietReading')
WHERE status='analyzed' AND json_valid(profile_json) AND json_type(profile_json,'$.audioAnalysis')='object';
