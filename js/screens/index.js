import { registerHome } from './home.js';
import { registerChallenge } from './challenge.js';
import { registerRecord } from './record.js';
import { registerCommunity } from './community.js';
import { registerSettings } from './settings.js';
import { registerBoard } from './board.js';

export function registerScreens() {
  registerHome();
  registerChallenge();
  registerRecord();
  registerCommunity();
  registerSettings();
  registerBoard();
}
