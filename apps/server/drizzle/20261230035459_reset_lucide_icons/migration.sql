-- Lucide left the app. Projects that used one of its icons go back to the default folder.
UPDATE `projects` SET `icon` = '{"kind":"automatic"}' WHERE json_extract(`icon`, '$.kind') = 'lucide';
