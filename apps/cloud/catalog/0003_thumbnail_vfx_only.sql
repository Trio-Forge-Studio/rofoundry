UPDATE contribution SET status = 'withdrawn'
WHERE owner = 'intelfy:public' AND mime = 'application/zip'
  AND status IN ('pending', 'approved');

UPDATE reference SET downloadAfter = NULL WHERE kind = 'ui';
