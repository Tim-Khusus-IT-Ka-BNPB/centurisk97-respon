import { classHelper } from "@centurisk97/platform/kit";

// The kit's class helper, told respon's own type sizes: none may be read as a colour, or "text-tab text-muted"
// would lose one.
export const cn = classHelper(["tab", "headline", "display", "heading"]);
