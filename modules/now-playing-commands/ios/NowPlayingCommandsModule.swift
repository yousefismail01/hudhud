import ExpoModulesCore
import MediaPlayer

/**
 The lock screen's previous / next track buttons for the reciting AudioPlayer (expo-audio wires them for a playlist
 only). expo-audio's MediaController owns play/pause and the scrubber: on every setActiveForLockScreen and
 updateLockScreenMetadata it removes only its own targets and sets nextTrack/previousTrack disabled. So JS calls
 `enable()` after each of those; both are dispatched to the main queue from the JS thread, in order, so this runs after
 expo-audio's. Our targets are removed and added again on each enable (the newest target is ours), and the ±seek
 commands are disabled so the track buttons show.
 */
public class NowPlayingCommandsModule: Module {
  private var nextTarget: Any?
  private var previousTarget: Any?

  public func definition() -> ModuleDefinition {
    Name("NowPlayingCommands")

    Events("onNext", "onPrevious")

    Function("enable") {
      DispatchQueue.main.async { [weak self] in
        self?.enableOnMain()
      }
    }

    Function("disable") {
      DispatchQueue.main.async { [weak self] in
        self?.disableOnMain()
      }
    }

    OnDestroy {
      DispatchQueue.main.async { [weak self] in
        self?.disableOnMain()
      }
    }
  }

  private func enableOnMain() {
    let center = MPRemoteCommandCenter.shared()
    removeTargets()
    nextTarget = center.nextTrackCommand.addTarget { [weak self] _ in
      self?.sendEvent("onNext", [:])
      return .success
    }
    previousTarget = center.previousTrackCommand.addTarget { [weak self] _ in
      self?.sendEvent("onPrevious", [:])
      return .success
    }
    center.skipForwardCommand.isEnabled = false
    center.skipBackwardCommand.isEnabled = false
    center.nextTrackCommand.isEnabled = true
    center.previousTrackCommand.isEnabled = true
  }

  private func disableOnMain() {
    let center = MPRemoteCommandCenter.shared()
    removeTargets()
    center.nextTrackCommand.isEnabled = false
    center.previousTrackCommand.isEnabled = false
  }

  private func removeTargets() {
    let center = MPRemoteCommandCenter.shared()
    if let nextTarget { center.nextTrackCommand.removeTarget(nextTarget) }
    if let previousTarget { center.previousTrackCommand.removeTarget(previousTarget) }
    nextTarget = nil
    previousTarget = nil
  }
}
