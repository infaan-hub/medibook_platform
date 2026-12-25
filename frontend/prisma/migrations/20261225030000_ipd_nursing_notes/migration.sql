-- CreateTable
CREATE TABLE "ipd_nursing_note" (
    "id" SERIAL NOT NULL,
    "admission_id" INTEGER NOT NULL,
    "patient_id" INTEGER NOT NULL,
    "author_id" INTEGER NOT NULL,
    "note_type" VARCHAR(40) NOT NULL DEFAULT 'progress',
    "content" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ipd_nursing_note_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ipd_nursing_note_admission_id_created_at_idx" ON "ipd_nursing_note"("admission_id", "created_at");
CREATE INDEX "ipd_nursing_note_patient_id_idx" ON "ipd_nursing_note"("patient_id");

ALTER TABLE "ipd_nursing_note" ADD CONSTRAINT "ipd_nursing_note_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "ipd_admission"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_nursing_note" ADD CONSTRAINT "ipd_nursing_note_patient_id_fkey" FOREIGN KEY ("patient_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "ipd_nursing_note" ADD CONSTRAINT "ipd_nursing_note_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "accounts_user"("id") ON DELETE CASCADE ON UPDATE CASCADE;

