import { reactConfig } from "@biggest/config/eslint/react";

export default [...reactConfig, { ignores: ["dist/**"] }];
