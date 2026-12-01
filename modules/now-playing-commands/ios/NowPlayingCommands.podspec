Pod::Spec.new do |s|
  s.name           = 'NowPlayingCommands'
  s.version        = '1.0.0'
  s.summary        = 'Previous / next track buttons on the lock screen for a lone AudioPlayer'
  s.description    = 'Enables MPRemoteCommandCenter next/previous track commands and sends them to JS.'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = { :ios => '16.4' }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
