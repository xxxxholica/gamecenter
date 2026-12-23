// ステージ別の足場・敵・ギミック配置データ(stage.ts の肥大化防止のため分離)
import * as THREE from 'three';
import {
  CassetteTape, StageBlock, StreetObstacle,
  GrindRail, FireHydrant, SubwooferPad, SteamVent, LaserGrid, MovingPlatform,
  CrumblingPlatform, Checkpoint, VerticalLaserTrap
} from '../entities/objects';
import { SecurityBot, SkaterDog, SurveillanceDrone } from '../entities/enemies';
import { TextureGenerator } from './textures';
import type { Stage } from './stage';

export function addSign(s: Stage, x: number, y: number, text: string): void {
  const sign = new THREE.Mesh(
    new THREE.BoxGeometry(3.4, 1.7, 0.2),
    new THREE.MeshStandardMaterial({ map: TextureGenerator.getNeonBillboardTexture(text), roughness: 0.4 })
  );
  sign.position.set(x, y, -1.9);
  s.bgGroup.add(sign);
}

export function buildStage1(s: Stage): void {
  s.addPlatform(-6, 0, 30, 4, true);

  addSign(s, 4, 4.4, 'JUMP: Z/SPACE');
  addSign(s, 15, 4.4, 'SPIN: X/K');
  addSign(s, 23, 4.4, 'HIT HYDRANT!');

  s.addBlock(new StageBlock(8, 3.2, 'question'));
  s.addBlock(new StageBlock(10, 3.2, 'brick'));
  s.addBlock(new StageBlock(12, 3.2, 'question'));
  s.addBlock(new StageBlock(14, 3.2, 'brick'));

  s.addEnemy(new SecurityBot(18.5, 0, 1.5));
  s.addObstacle(new StreetObstacle(20.5, 0, 'cardboard'));

  s.addFireHydrant(new FireHydrant(23, 0));
  s.addCassette(new CassetteTape(23, 6.2, true));

  s.addGrindRail(new GrindRail(24.5, 1.4, 7.5));

  s.addPlatform(29, 0, 19.5, 4, true);
  s.addCheckpoint(new Checkpoint(30.5, 0));

  s.addSteamVent(new SteamVent(32, 0));
  s.addEnemy(new SkaterDog(36, 0, 4));

  s.addPlatform(36, 2.6, 8, 0.5);
  s.addCassette(new CassetteTape(38, 3.8));
  s.addCassette(new CassetteTape(40, 3.8));
  s.addCassette(new CassetteTape(42, 3.8));

  s.addObstacle(new StreetObstacle(46, 0, 'trash_can'));

  s.addPlatform(55, 0, 20.5, 4, true);
  s.addCheckpoint(new Checkpoint(56.5, 0));

  s.addPlatform(58, 1.6, 5, 1.6);
  s.addPlatform(63, 3.0, 5, 3.0);
  s.addEnemy(new SurveillanceDrone(62.5, 4.8, 3.5));

  s.addBlock(new StageBlock(68, 6.2, 'brick'));
  s.addBlock(new StageBlock(70, 6.2, 'question'));
  s.addBlock(new StageBlock(72, 6.2, 'brick'));

  s.addLaserGrid(new LaserGrid(72, 0, 3.0, 1.15, true));

  s.addPlatform(82, 0, 30, 4, true);
  s.addCheckpoint(new Checkpoint(83.5, 0));

  s.addEnemy(new SkaterDog(91, 0, 4));

  s.addObstacle(new StreetObstacle(86, 0, 'trash_can'));
  s.addGrindRail(new GrindRail(88, 1.2, 8.0));

  s.addBlock(new StageBlock(98, 3.2, 'brick'));
  s.addBlock(new StageBlock(99, 3.2, 'question'));
  s.addBlock(new StageBlock(100, 3.2, 'brick'));

  s.addEnemy(new SecurityBot(106, 0, 2.5));

  s.addSubwoofer(new SubwooferPad(110, 0));

  s.addPlatform(115, 1.5, 8, 1.5);
  s.addPlatform(123, 2.8, 8, 2.8);
  s.addPlatform(131, 3.5, 14, 3.5);
}

export function buildStage2(s: Stage): void {
  s.addPlatform(-6, 0, 30, 4);

  s.addBlock(new StageBlock(8, 3.2, 'question'));
  s.addBlock(new StageBlock(10, 3.2, 'question'));
  s.addBlock(new StageBlock(12, 3.2, 'brick'));

  s.addSteamVent(new SteamVent(14, 0));
  s.addObstacle(new StreetObstacle(17, 0, 'trash_can'));
  s.addEnemy(new SecurityBot(20, 0, 3));

  // 線路1(X 24〜38): 停車中の電車の屋根を橋にして渡る(両側3.5mの穴)
  s.addPlatform(27.5, 1.8, 7, 2.8);
  s.addEnemy(new SkaterDog(31, 1.8, 3.0));
  s.addGrindRail(new GrindRail(27.5, 2.8, 7.0));
  s.addCassette(new CassetteTape(30, 4.0));
  s.addCassette(new CassetteTape(32, 4.0));

  s.addPlatform(38, 0, 26, 4);
  s.addCheckpoint(new Checkpoint(39.5, 0));

  // レーザーと犬の行動範囲が重ならないよう離して配置
  s.addLaserGrid(new LaserGrid(43, 0, 3.5, 1.15, false));
  s.addEnemy(new SkaterDog(56, 0, 4));

  s.addPlatform(49, 2.6, 7, 0.5);
  s.addBlock(new StageBlock(51, 5.6, 'question', true));
  s.addBlock(new StageBlock(53, 5.6, 'brick'));

  // 線路2(X 64〜76): 電車の屋根を橋にして渡る
  s.addPlatform(67.5, 1.8, 5, 2.8);
  s.addEnemy(new SurveillanceDrone(70, 4.2, 4));

  s.addPlatform(76, 0, 28, 4);
  s.addCheckpoint(new Checkpoint(77.5, 0));

  s.addBlock(new StageBlock(82, 3.2, 'question'));
  s.addBlock(new StageBlock(84, 3.2, 'brick'));
  s.addBlock(new StageBlock(86, 3.2, 'question'));

  s.addEnemy(new SecurityBot(86, 0, 2.5));
  s.addLaserGrid(new LaserGrid(92, 0, 3.2, 1.15, true));

  s.addSubwoofer(new SubwooferPad(98, 0));

  // 線路3(X 104〜118): 動く足場のみで渡る奈落区間
  s.addMovingPlatform(new MovingPlatform(108, 0.5, 5.0, 4.0, 0, 1.9, 'gondola'));

  s.addPlatform(118, 0, 32, 4);
  s.addCheckpoint(new Checkpoint(119.5, 0));
  // しゃがみ回避用(1.15)とジャンプ回避用(0.6)の2連レーザー(2.3だと立ったまま通れてしまう)
  s.addLaserGrid(new LaserGrid(123, 0, 3.2, 1.15, true));
  s.addLaserGrid(new LaserGrid(129, 0, 3.2, 0.6, false));
  s.addEnemy(new SkaterDog(134, 0, 3));

  s.addPlatform(136, 1.5, 8, 1.5);
  s.addPlatform(144, 3.5, 12, 3.5);

}

export function buildStage3(s: Stage): void {
  s.addPlatform(-6, 0, 28, 4);

  s.addBlock(new StageBlock(7, 3.2, 'question'));
  s.addBlock(new StageBlock(9, 3.2, 'brick'));
  s.addBlock(new StageBlock(11, 3.2, 'question'));

  s.addObstacle(new StreetObstacle(15, 0, 'cardboard'));
  s.addEnemy(new SecurityBot(17, 0, 3));
  s.addFireHydrant(new FireHydrant(20, 0));

  s.addCrumblingPlatform(new CrumblingPlatform(24, 1.6, 2.4));
  s.addCrumblingPlatform(new CrumblingPlatform(27.6, 1.6, 2.4));
  s.addCrumblingPlatform(new CrumblingPlatform(31.2, 1.6, 2.4));
  s.addEnemy(new SurveillanceDrone(27, 4.4, 4));
  s.addCassette(new CassetteTape(26, 2.8));
  s.addCassette(new CassetteTape(28, 2.8));
  s.addCassette(new CassetteTape(30, 2.8));

  // 動く足場とめり込まないよう長さを調整
  s.addPlatform(34, 2.4, 17, 5);
  s.addCheckpoint(new Checkpoint(35.5, 2.4));
  s.addEnemy(new SkaterDog(43, 2.4, 4));

  s.addGrindRail(new GrindRail(36, 3.6, 8.0));

  s.addPlatform(42, 5.0, 6, 0.6);
  s.addBlock(new StageBlock(44, 8.0, 'question', true));
  s.addBlock(new StageBlock(46, 8.0, 'brick'));

  // 両端の屋上にめり込まない往復範囲(X 55.5〜62.5)
  s.addMovingPlatform(new MovingPlatform(59, 2.2, 5.0, 3.5, 0, 2.3));
  s.addEnemy(new SurveillanceDrone(60, 5.0, 5));

  s.addPlatform(68, 1.5, 22, 5);
  s.addCheckpoint(new Checkpoint(69.5, 1.5));
  s.addBlock(new StageBlock(74, 4.7, 'question'));
  s.addBlock(new StageBlock(76, 4.7, 'brick'));
  s.addEnemy(new SecurityBot(74, 1.5, 2.5));
  // 低いビーム(しゃがみでは潜れない。ジャンプで越える)
  s.addLaserGrid(new LaserGrid(80, 1.5, 3.2, 0.6, true));

  s.addSubwoofer(new SubwooferPad(87, 1.5));

  // 足場間に収まる上下移動範囲
  s.addMovingPlatform(new MovingPlatform(93, 2.8, 5.0, 0, 1.6, 2.3));
  s.addEnemy(new SurveillanceDrone(95, 5.2, 5));

  s.addPlatform(101, 2.0, 23, 5);
  s.addCheckpoint(new Checkpoint(102.5, 2.0));
  s.addObstacle(new StreetObstacle(106, 2.0, 'cardboard'));
  s.addEnemy(new SkaterDog(110, 2.0, 4));
  s.addObstacle(new StreetObstacle(115, 2.0, 'cardboard'));

  // 12mの奈落を渡るレール上にジャンプ必須の低レーザーを配置して単調化を防ぐ
  s.addGrindRail(new GrindRail(124, 2.4, 12.0));
  s.addLaserGrid(new LaserGrid(129.5, 2.4, 1.5, 0.55, false));

  s.addPlatform(136, 1.5, 22, 4);
  s.addCheckpoint(new Checkpoint(137.5, 1.5));
  s.addEnemy(new SecurityBot(140, 1.5, 2.5));
  s.addPlatform(144, 2.8, 12, 2.8);
}

export function buildStage4(s: Stage): void {
  // BGMのテンポに合わせ、4拍(2.5秒)を1周期にする
  const BEAT_PERIOD = 2.5;
  // 発射時間の割合。交互の点滅でも「両方が消える」瞬間がなく、必ずどちらかは撃っている
  const LASER_DUTY = 0.7;

  s.addPlatform(-6, 0, 30, 4, true);

  s.addBlock(new StageBlock(6, 3.2, 'question'));
  s.addBlock(new StageBlock(8, 3.2, 'question'));
  s.addBlock(new StageBlock(10, 3.2, 'question'));
  s.addBlock(new StageBlock(12, 3.2, 'brick'));

  s.addFireHydrant(new FireHydrant(15, 0));
  s.addEnemy(new SkaterDog(17, 0, 3.5));
  s.addObstacle(new StreetObstacle(19, 0, 'cardboard'));

  s.addPlatform(26, 1.8, 8, 1.8);
  s.addGrindRail(new GrindRail(27, 2.8, 6.0));
  s.addEnemy(new SurveillanceDrone(30, 4.6, 4));

  s.addPlatform(36, 0, 26, 4, true);
  s.addCheckpoint(new Checkpoint(37.5, 0));

  s.addLaserGrid(new LaserGrid(40, 0, 3.5, 1.15, true, { period: BEAT_PERIOD, phase: 0, duty: LASER_DUTY }));
  // 2基目は低いビーム(しゃがみでは潜れない。ジャンプで越える)
  s.addLaserGrid(new LaserGrid(52, 0, 3.0, 0.6, true, { period: BEAT_PERIOD, phase: 0.5, duty: LASER_DUTY }));

  s.addSteamVent(new SteamVent(46, 0));
  s.addPlatform(48, 2.8, 6, 0.6);
  s.addBlock(new StageBlock(50, 5.8, 'question', true));

  s.addEnemy(new SurveillanceDrone(58, 4.6, 3.5));

  s.addMovingPlatform(new MovingPlatform(64, 2.0, 7.0, 4.5, 0, 2.8));

  s.addPlatform(76, 0, 30, 4, true);
  s.addCheckpoint(new Checkpoint(77.5, 0));

  s.addBlock(new StageBlock(82, 3.2, 'question'));
  s.addBlock(new StageBlock(84, 3.2, 'brick'));
  s.addBlock(new StageBlock(86, 3.2, 'question'));

  s.addEnemy(new SecurityBot(84, 0, 2.5));

  s.addSubwoofer(new SubwooferPad(90, 0));

  // レールの3m間隔支柱とレーザー両端(96.4/102.4)の位置を揃える
  s.addGrindRail(new GrindRail(93, 2.8, 12.8));
  s.addLaserGrid(new LaserGrid(96.4, 0, 3.0, 1.15, true, { period: BEAT_PERIOD, phase: 0, duty: LASER_DUTY }));
  s.addLaserGrid(new LaserGrid(102.4, 0, 3.0, 0.6, true, { period: BEAT_PERIOD, phase: 0.5, duty: LASER_DUTY }));

  // レール上空のドローンは入口と出口で移動範囲が重ならない2体に整理
  s.addEnemy(new SurveillanceDrone(95, 4.2, 2.0, 1));
  s.addEnemy(new SurveillanceDrone(105, 4.0, 2.0, -1));

  // サブウーファーが宙に浮かないよう専用足場を置き、跳躍で上空カセットを取れる配置にする
  s.addPlatform(108, 0, 4, 4, true);
  s.addSubwoofer(new SubwooferPad(110, 0));
  s.addCassette(new CassetteTape(109, 8.0));
  s.addCassette(new CassetteTape(111, 8.0));

  // 段の間の穴は4〜6m(走り幅跳びの限界の約半分)。最上段には跳び越えるレーザーを置く
  s.addPlatform(116, 1.5, 6, 1.5);
  s.addEnemy(new SkaterDog(119, 1.5, 2.5));
  s.addPlatform(127, 2.8, 6, 2.8);
  s.addEnemy(new SecurityBot(130, 2.8, 2.0));
  s.addPlatform(139, 3.8, 6, 3.8);
  s.addCheckpoint(new Checkpoint(140, 3.8));
  s.addLaserGrid(new LaserGrid(141.5, 3.8, 2.5, 0.6, true, { period: BEAT_PERIOD, phase: 0, duty: LASER_DUTY }));
  s.addCassette(new CassetteTape(141.5, 5.4));
  s.addCassette(new CassetteTape(143.5, 5.4));

  s.addPlatform(150, 2.0, 10, 2.0);
  s.addPlatform(154, 4.0, 14, 4.0);
}

// 穴は走り幅跳び限界(約10m)と犬の跳躍(3.6m)未満に収め、犬の大群も同じルートを追えるようにする
export function buildStage5(s: Stage): void {
  // BGM(124BPM)の4拍 = 約1.94秒を、ビート同期レーザーの1周期にする
  const BEAT_PERIOD = 1.94;
  // 発射時間の割合。交互点滅でも、両方が消える瞬間はない
  const LASER_DUTY = 0.65;

  s.addPlatform(-6, 0, 34, 4, true);
  s.addObstacle(new StreetObstacle(13, 0, 'cardboard'));
  s.addFireHydrant(new FireHydrant(20, 0));
  s.addCassette(new CassetteTape(9, 2.6));
  s.addCassette(new CassetteTape(24, 2.6));

  s.addPlatform(35, 0, 16, 4, true);
  s.addCheckpoint(new Checkpoint(36.5, 0));
  s.addLaserGrid(new LaserGrid(41, 0, 3.5, 1.15, true, { period: BEAT_PERIOD, phase: 0, duty: LASER_DUTY }));
  s.addLaserGrid(new LaserGrid(46.5, 0, 3.0, 0.6, true, { period: BEAT_PERIOD, phase: 0.5, duty: LASER_DUTY }));

  s.addPlatform(58, 1.5, 6, 1.5);
  s.addEnemy(new SecurityBot(61, 1.5, 2.0));
  s.addPlatform(67, 3.0, 6, 3.0);
  s.addPlatform(76, 4.2, 6, 4.2);
  s.addEnemy(new SurveillanceDrone(70, 6.4, 4));

  s.addCrumblingPlatform(new CrumblingPlatform(85, 4.2, 2.0));
  s.addCrumblingPlatform(new CrumblingPlatform(88.4, 4.2, 2.0));
  s.addCrumblingPlatform(new CrumblingPlatform(91.8, 4.4, 2.0));
  s.addCrumblingPlatform(new CrumblingPlatform(95.2, 4.4, 2.0));
  s.addCassette(new CassetteTape(89, 5.6));
  s.addCassette(new CassetteTape(93, 5.8));

  s.addPlatform(99, 3.4, 10, 3.4);
  s.addCheckpoint(new Checkpoint(100.5, 3.4));
  s.addEnemy(new SecurityBot(105, 3.4, 2.5));
  // 両端の足場(109/124)に食い込まない範囲(110.1〜123.1)かつ最大速度7.2m/s(走速9.8未満)に設定
  s.addMovingPlatform(new MovingPlatform(114.1, 3.0, 5.0, 4.0, 0, 1.8));
  s.addEnemy(new SurveillanceDrone(116, 6.0, 4.5));

  s.addPlatform(124, 3.2, 14, 3.2);
  s.addCheckpoint(new Checkpoint(125.5, 3.2));
  s.addSubwoofer(new SubwooferPad(132, 3.2));
  s.addCassette(new CassetteTape(132, 10.0));

  s.addPlatform(142, 0, 44, 4, true);
  s.addCheckpoint(new Checkpoint(143.5, 0));
  s.addLaserGrid(new LaserGrid(149, 0, 3.0, 1.15, true, { period: BEAT_PERIOD, phase: 0, duty: LASER_DUTY }));
  s.addLaserGrid(new LaserGrid(155, 0, 3.0, 0.6, true, { period: BEAT_PERIOD, phase: 0.5, duty: LASER_DUTY }));
  s.addEnemy(new SecurityBot(152, 0, 2.5));
  s.addGrindRail(new GrindRail(161, 2.8, 12.8));
  s.addLaserGrid(new LaserGrid(164.4, 0, 3.0, 1.15, true, { period: BEAT_PERIOD, phase: 0, duty: LASER_DUTY }));
  s.addLaserGrid(new LaserGrid(170.4, 0, 3.0, 0.6, true, { period: BEAT_PERIOD, phase: 0.5, duty: LASER_DUTY }));
  s.addEnemy(new SurveillanceDrone(165, 4.2, 4));
  s.addEnemy(new SurveillanceDrone(171, 4.4, 4.5));
  s.addObstacle(new StreetObstacle(178, 0, 'cardboard'));

  s.addPlatform(194, 0, 5, 4, true);
  s.addCheckpoint(new Checkpoint(195.5, 0));
  const SHORT_SHAKE = 0.35;
  for (const px of [201, 204.4, 207.8, 211.2]) {
    s.addCrumblingPlatform(new CrumblingPlatform(px, 0, 2.0, SHORT_SHAKE));
  }
  s.addLaserGrid(new LaserGrid(202.6, 0, 3.0, 0.6, true, { period: BEAT_PERIOD, phase: 0, duty: LASER_DUTY }));
  s.addLaserGrid(new LaserGrid(208.6, 0, 3.0, 0.6, true, { period: BEAT_PERIOD, phase: 0.5, duty: LASER_DUTY }));
  s.addEnemy(new SurveillanceDrone(206, 4.2, 4, -1));
  s.addCassette(new CassetteTape(205.4, 2.6));
  s.addPlatform(217, 0, 3, 4, true);
  s.addCheckpoint(new Checkpoint(218, 0));

  s.addPlatform(224, 1.5, 4, 1.5);
  s.addCrumblingPlatform(new CrumblingPlatform(232, 2.7, 2.0, SHORT_SHAKE));
  s.addCrumblingPlatform(new CrumblingPlatform(236.2, 3.9, 2.0, SHORT_SHAKE));
  s.addCrumblingPlatform(new CrumblingPlatform(240.4, 5.1, 2.0, SHORT_SHAKE));
  s.addCrumblingPlatform(new CrumblingPlatform(244.6, 6.3, 2.0, SHORT_SHAKE));
  s.addCassette(new CassetteTape(237.2, 5.4));
  s.addPlatform(249, 6.3, 8, 6.3);
  s.addCheckpoint(new Checkpoint(250.5, 6.3));
  s.addEnemy(new SurveillanceDrone(252, 8.8, 3, 1));
  s.addEnemy(new SurveillanceDrone(255, 9.6, 2.5, -1));

  // 往復範囲(265.5〜276 / 273.5〜284)は両端の足場(264/286)に食い込まない設定
  s.addPlatform(258, 2.0, 6, 2.0);
  s.addMovingPlatform(new MovingPlatform(268.5, 2.0, 4.5, 3.0, 0, 1.8));
  s.addMovingPlatform(new MovingPlatform(276.5, 3.6, 4.5, 3.0, 0, 1.6));
  s.addEnemy(new SurveillanceDrone(270, 5.8, 3.5, 1));
  s.addEnemy(new SurveillanceDrone(279, 7.0, 3.5, -1));

  // 縦穴(幅7m・落下上限13m/s)はレーザー間隔9m(体高差引約0.55秒)で左右2〜3m回避できる設計。
  // 3本目通過後(revealY以下)に1面の街へ帰還し、底のゴールへ着地してクリアとなる。
  const TOP = 33.5;
  const SX = 358.5; // 縦穴の左の壁(最上段の台の右端)
  s.addPlatform(286, 2.0, 8, 2.0);
  s.addCheckpoint(new Checkpoint(288.5, 2.0));
  s.addSubwoofer(new SubwooferPad(287, 2.0));
  s.addCassette(new CassetteTape(287, 9.0));
  for (let i = 0; i < 8; i++) {
    s.addPlatform(297.5 + 6.5 * i, 5.5 + 3.5 * i, 3, 5.5 + 3.5 * i);
  }
  // 階段の隙間から上向きに撃つレーザーは周期・位相・速度を分散させて不意打ちを作る
  const STEP_LASER_CONFIGS = [
    { x: 301.8, period: 1.5, phase: 0.15, speed: 17 },
    { x: 308.3, period: 2.8, phase: 0.70, speed: 36 },
    { x: 314.8, period: 1.1, phase: 0.40, speed: 14 },
    { x: 321.3, period: 2.3, phase: 0.10, speed: 29 },
    { x: 327.8, period: 0.9, phase: 0.85, speed: 21 },
    { x: 334.3, period: 3.2, phase: 0.55, speed: 40 },
    { x: 340.8, period: 1.7, phase: 0.30, speed: 16 },
    { x: 347.3, period: 2.0, phase: 0.95, speed: 27 },
  ];
  for (const cfg of STEP_LASER_CONFIGS) {
    s.addVerticalLaserTrap(new VerticalLaserTrap(cfg.x, 0, 42, cfg.period, cfg.phase, cfg.speed));
  }

  s.addPlatform(SX - 9, TOP, 9, TOP - 9.5);
  s.addCheckpoint(new Checkpoint(SX - 7.5, TOP));
  // 最上段の台の上空の天井(大ジャンプで右の壁を越えるのを防ぐ)
  s.addPlatform(SX - 9, TOP + 8, 18, 2);
  // 縦穴の右の壁: 上空での外回りを防ぎ、落下中に縦穴として囲みつつ、着地時に自然に上へ見切れるよう下端を y=9.5 (3本目のレーザー y=10.9 より下)に設定
  s.addPlatform(SX + 7, TOP + 8, 24, (TOP + 8) - 9.5);
  // 縦穴の底に1面と同じ地上道路を接続し、落下先にゴールを置く
  s.addPlatform(SX, 0.0, 34, 4, true, false, true);
  s.addFireHydrant(new FireHydrant(SX + 19, 0));
  s.addObstacle(new StreetObstacle(SX + 23, 0, 'trash_can'));
  s.addObstacle(new StreetObstacle(SX + 27, 0, 'cardboard'));
  addSign(s, SX + 21, 4.4, 'BRONX STREET');
  // 縦穴のレーザー3本は空き側をランダムにし、安全ルートの目印としてカセットを置く
  const shaftLaserYs = [28.9, 19.9, 10.9];
  for (const y of shaftLaserYs) {
    const openLeft = Math.random() < 0.5;
    const laserX = openLeft ? SX + 3.0 : SX;
    const tapeX = openLeft ? SX + 1.5 : SX + 5.5;
    s.addLaserGrid(new LaserGrid(laserX, y, 4.0, 0.6, false));
    s.addCassette(new CassetteTape(tapeX, y + 0.6));
  }
  s.dropShaft = { x0: SX, x1: SX + 7, topY: TOP, fallSpeedLimit: 13, revealY: 8.5, wallXs: [SX - 9, SX + 7] };
}
