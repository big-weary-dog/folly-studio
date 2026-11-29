// The tutorial's flag on an account (spec/http "Accounts", spec/studio "Tutorial"): PUT /api/me/tour's body.
import { z } from 'zod';

export const Tour = z.strictObject({ seen: z.literal(true, { error: 'tour.seen must be true.' }) });
export type Tour = z.output<typeof Tour>;
