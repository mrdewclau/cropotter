# Export only the label you are viewing

In multi-file batches, open a file’s **Preview labels** and select **Download this label**. In a normal result containing several labels, select **This label PDF** beside the preview controls. The full PDF and ZIP actions retain their existing meaning.

The one-page PDF copies the selected prepared page, including its existing raster and page boxes. It does not rerender the source or change the barcode pixels. Every copy is confirmed to be a portrait 4 × 6 page (288 × 432 points), with print scaling set to None. If the prepared label needs crop review, the existing acknowledgment must be made before the single-page download becomes available. Batch preview also waits for the selected page to render. Changing pages or closing a view discards superseded downloads.

The synthetic test compares the image stream in the single-page PDF to the same page in the downloaded full batch and distinguishes it from the first page. Browser checks also enforce visible buttons and no scrolling on compact phone, standard phone, short landscape and desktop layouts.
