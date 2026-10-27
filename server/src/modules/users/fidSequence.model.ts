import mongoose, { Schema } from 'mongoose';

interface FidSequenceDocument {
  _id: number;
  sequence: number;
}

const fidSequenceSchema = new Schema<FidSequenceDocument>({
  _id: { type: Number, required: true },
  sequence: { type: Number, required: true, default: 0 },
});

export const FidSequence = mongoose.model<FidSequenceDocument>(
  'FidSequence',
  fidSequenceSchema,
);
