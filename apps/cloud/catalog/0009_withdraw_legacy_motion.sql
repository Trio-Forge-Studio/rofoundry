UPDATE contribution SET status = 'withdrawn'
WHERE status IN ('pending', 'approved')
  AND (kind = 'rig' OR (kind = 'animation' AND mime <> 'model/gltf-binary'));
