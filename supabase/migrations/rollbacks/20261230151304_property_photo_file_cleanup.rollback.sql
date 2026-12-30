-- Rolls back property_photo_file_cleanup: a deleted property photo leaves its
-- file again. Files already queued are still removed.
drop trigger trg_property_images_enqueue_deleted_files on public.property_images;
drop function public.enqueue_deleted_property_image_files();
